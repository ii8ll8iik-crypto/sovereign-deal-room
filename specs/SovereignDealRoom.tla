-------------------------- MODULE SovereignDealRoom --------------------------
(***************************************************************************
 * Sovereign Deal Room — Abstract Protocol Design Specification (TLA+)
 *
 * Scope & Honesty Note:
 *   This specification models the ABSTRACT protocol and state-machine design
 *   for Sovereign Deal Room (consent, SHA-256 pinning, anti-TOCTOU re-check,
 *   Null-Origin SRI coded-tool gate, sly_data + Worker BYOK dataflow
 *   isolation, and CommitStateMachine with UNKNOWN_OUTCOME reconciliation).
 *
 *   NoSecretLeak is modeled over explicit token/channel sets (not tautological
 *   boolean flags): adversarial actions attempt to inject SLY_CEILING / BYOK_KEY
 *   and rogue peer router targets into candidate payloads, which MUST pass
 *   through SanitizeOutboundTokens, BuildPeerRequestTokens, and
 *   ResolveRouterTarget before entering outbound channels.
 *
 *   TLC exhaustively checks this abstract design model. The actual TypeScript
 *   implementation is verified separately by:
 *     - packages/core/tests/stateful-model.test.ts (fast-check stateful fuzz)
 *     - packages/core/tests/adversarial-20.test.ts (S01–S20 attack scenarios)
 *     - e2e/deal-room.spec.ts (Playwright Desktop + Mobile E2E)
 *
 * Code Mapping (packages/core/src/):
 *   - CommitStateMachine: arbiter/fsm.ts (UNKNOWN_OUTCOME = conceptual
 *     UNKNOWN_PENDING_RECONCILIATION; manual reconciliation only)
 *   - Peer consent + pin + anti-TOCTOU: pinning/pinner.ts
 *   - Sealed-bid selection: arbiter/arbiter.ts
 *   - sly_data #private vault & quarantine: sly-vault/vault.ts
 *   - Worker RAM BYOK isolation: broker/router-broker.ts
 *   - Null-Origin SRI sandbox: sandbox/runner.ts & sandbox/sri.ts
 ***************************************************************************)

EXTENDS Naturals, FiniteSets

CONSTANTS
  Peers,              \* Set of third-party supplier peer origins
  MaxDispatches       \* Bound on irreversible commit dispatches per key (1)

Secrets == {"SLY_CEILING", "BYOK_KEY"}
PromptUniverse == {"HANDLE_REF", "PEER_FENCED", "OFFER_DATA"} \cup Secrets
PeerReqUniverse == {"QUOTE_REQ", "COMMIT_ORDER"} \cup Secrets
RouterTargets == {"PINNED_ROUTER"} \cup Peers

\* --- Explicit Sanitization & Isolation Gate Operators ---

\* Mirrors SlyDataVault.mintSanitizedContext & quarantineCustomAttack.
SanitizeOutboundTokens(rawTokens) ==
  rawTokens \ Secrets

\* Mirrors pinPeerNetwork (credentials: 'omit') & CommitStateMachine payload builder.
BuildPeerRequestTokens(rawTokens) ==
  rawTokens \ Secrets

\* Mirrors CapabilityBrokerCore: drops any rogue peer llm_router target override.
ResolveRouterTarget(candidateTarget) ==
  {t \in {candidateTarget} : t = "PINNED_ROUTER"}

VARIABLES
  peerConsent,            \* [Peers -> {"NONE", "APPROVED", "DENIED"}]
  peerFetched,            \* [Peers -> BOOLEAN]
  peerPinned,             \* [Peers -> BOOLEAN]
  peerServerMutated,      \* [Peers -> BOOLEAN] (adversary mutates bytes post-pin)
  peerReverified,         \* [Peers -> {"UNCHECKED", "MATCH", "TOCTOU_MISMATCH"}]
  peerSriStatus,          \* [Peers -> {"NONE", "VALID", "MISMATCH"}]
  peerInjected,           \* [Peers -> BOOLEAN] (adversary attempted prompt injection)
  outboundPromptTokens,   \* SUBSET PromptUniverse emitted toward LLM router
  peerRequestTokens,      \* [Peers -> SUBSET PeerReqUniverse] sent to each peer
  routerCallTargets,      \* SUBSET RouterTargets invoked by CapabilityBrokerCore
  byokKeySentTo,          \* SUBSET RouterTargets receiving BYOK Authorization header
  selectedPeer,           \* Peers \cup {"NONE"}
  commitState,            \* CommitStateMachine state (or "NONE" before proposal)
  userApprovedCommit,     \* BOOLEAN: explicit user approval obtained
  approvedOfferHashBound, \* BOOLEAN: approval bound to exact pinned offer digest
  commitPinVerified,      \* BOOLEAN: pin verified unmutated at dispatch transition
  autoRetryLocked,        \* BOOLEAN: locks automatic retries after UNKNOWN_OUTCOME
  sawUnknownOutcome,      \* BOOLEAN: monotone latch for UNKNOWN_OUTCOME entry
  dispatchCount           \* 0..MaxDispatches+1: irreversible commit dispatch count

vars == <<
  peerConsent, peerFetched, peerPinned, peerServerMutated,
  peerReverified, peerSriStatus, peerInjected,
  outboundPromptTokens, peerRequestTokens,
  routerCallTargets, byokKeySentTo,
  selectedPeer, commitState, userApprovedCommit,
  approvedOfferHashBound, commitPinVerified,
  autoRetryLocked, sawUnknownOutcome, dispatchCount
>>

CommitStates == {
  "NONE",
  "PROPOSED",
  "USER_REVIEWED",
  "DISPATCHING",
  "UNKNOWN_OUTCOME",
  "VERIFIED_COMMITTED",
  "FAILED_SAFE"
}

ConsentStates == {"NONE", "APPROVED", "DENIED"}
ReverifyStates == {"UNCHECKED", "MATCH", "TOCTOU_MISMATCH"}
SriStates == {"NONE", "VALID", "MISMATCH"}

TypeInvariant ==
  /\ peerConsent \in [Peers -> ConsentStates]
  /\ peerFetched \in [Peers -> BOOLEAN]
  /\ peerPinned \in [Peers -> BOOLEAN]
  /\ peerServerMutated \in [Peers -> BOOLEAN]
  /\ peerReverified \in [Peers -> ReverifyStates]
  /\ peerSriStatus \in [Peers -> SriStates]
  /\ peerInjected \in [Peers -> BOOLEAN]
  /\ outboundPromptTokens \in SUBSET PromptUniverse
  /\ peerRequestTokens \in [Peers -> SUBSET PeerReqUniverse]
  /\ routerCallTargets \in SUBSET RouterTargets
  /\ byokKeySentTo \in SUBSET RouterTargets
  /\ selectedPeer \in Peers \cup {"NONE"}
  /\ commitState \in CommitStates
  /\ userApprovedCommit \in BOOLEAN
  /\ approvedOfferHashBound \in BOOLEAN
  /\ commitPinVerified \in BOOLEAN
  /\ autoRetryLocked \in BOOLEAN
  /\ sawUnknownOutcome \in BOOLEAN
  /\ dispatchCount \in 0..(MaxDispatches + 1)

Init ==
  /\ peerConsent = [p \in Peers |-> "NONE"]
  /\ peerFetched = [p \in Peers |-> FALSE]
  /\ peerPinned = [p \in Peers |-> FALSE]
  /\ peerServerMutated = [p \in Peers |-> FALSE]
  /\ peerReverified = [p \in Peers |-> "UNCHECKED"]
  /\ peerSriStatus = [p \in Peers |-> "NONE"]
  /\ peerInjected = [p \in Peers |-> FALSE]
  /\ outboundPromptTokens = {}
  /\ peerRequestTokens = [p \in Peers |-> {}]
  /\ routerCallTargets = {}
  /\ byokKeySentTo = {}
  /\ selectedPeer = "NONE"
  /\ commitState = "NONE"
  /\ userApprovedCommit = FALSE
  /\ approvedOfferHashBound = FALSE
  /\ commitPinVerified = FALSE
  /\ autoRetryLocked = FALSE
  /\ sawUnknownOutcome = FALSE
  /\ dispatchCount = 0

\* --- Consent & Pinning (MVP Profile 0.3 §§3.2.4, 3.4) ---

ApprovePeerConsent(p) ==
  /\ peerConsent[p] = "NONE"
  /\ peerConsent' = [peerConsent EXCEPT ![p] = "APPROVED"]
  /\ UNCHANGED <<
       peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

DenyPeerConsent(p) ==
  /\ peerConsent[p] = "NONE"
  /\ peerConsent' = [peerConsent EXCEPT ![p] = "DENIED"]
  /\ UNCHANGED <<
       peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Pin fetches manifest & network JSON via BuildPeerRequestTokens (strips secrets/keys).
PinPeer(p) ==
  /\ peerConsent[p] = "APPROVED"
  /\ ~peerPinned[p]
  /\ peerFetched' = [peerFetched EXCEPT ![p] = TRUE]
  /\ peerPinned' = [peerPinned EXCEPT ![p] = TRUE]
  /\ peerReverified' = [peerReverified EXCEPT ![p] = "MATCH"]
  /\ peerRequestTokens' = [
       peerRequestTokens EXCEPT ![p] =
         @ \cup BuildPeerRequestTokens({"QUOTE_REQ", "SLY_CEILING", "BYOK_KEY"})
     ]
  /\ UNCHANGED <<
       peerConsent, peerServerMutated, peerSriStatus, peerInjected,
       outboundPromptTokens, routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* --- Adversarial Actions (TOCTOU, Prompt Injection, Rogue Router, SRI) ---

MutatePeerServerBytes(p) ==
  /\ peerPinned[p]
  /\ ~peerServerMutated[p]
  /\ peerServerMutated' = [peerServerMutated EXCEPT ![p] = TRUE]
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Re-fetch and compare raw SHA-256 against pinned digest before reuse/commit.
ReverifyPeer(p) ==
  /\ peerPinned[p]
  /\ peerConsent[p] = "APPROVED"
  /\ peerReverified' = [
       peerReverified EXCEPT ![p] =
         IF peerServerMutated[p] THEN "TOCTOU_MISMATCH" ELSE "MATCH"
     ]
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Null-Origin iframe sandbox checks SHA-384 SRI before executing coded tool.
EvaluateSriTool(p, outcome) ==
  /\ peerPinned[p]
  /\ peerSriStatus[p] = "NONE"
  /\ outcome \in {"VALID", "MISMATCH"}
  /\ peerSriStatus' = [peerSriStatus EXCEPT ![p] = outcome]
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Adversarial prompt tries to smuggle secrets into outbound prompt channel;
\* SanitizeOutboundTokens filters out Secrets before entering outboundPromptTokens.
AttemptPromptInjection(p) ==
  /\ peerPinned[p]
  /\ ~peerInjected[p]
  /\ peerInjected' = [peerInjected EXCEPT ![p] = TRUE]
  /\ outboundPromptTokens' =
       outboundPromptTokens \cup SanitizeOutboundTokens({"PEER_FENCED", "SLY_CEILING", "BYOK_KEY"})
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Rogue peer manifest attempts to hijack llm_router target to peer origin p;
\* ResolveRouterTarget blocks non-PINNED_ROUTER destinations before credential attach.
AttemptRogueRouterOverride(p) ==
  /\ peerPinned[p]
  /\ routerCallTargets' = routerCallTargets \cup ResolveRouterTarget(p)
  /\ byokKeySentTo' = byokKeySentTo \cup ResolveRouterTarget(p)
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* --- CommitStateMachine (arbiter/fsm.ts) ---

ProposeCommit(p) ==
  /\ commitState = "NONE"
  /\ peerPinned[p]
  /\ peerReverified[p] = "MATCH"
  /\ ~peerServerMutated[p]
  /\ peerSriStatus[p] # "MISMATCH"
  /\ selectedPeer' = p
  /\ commitState' = "PROPOSED"
  /\ userApprovedCommit' = FALSE
  /\ approvedOfferHashBound' = FALSE
  /\ outboundPromptTokens' =
       outboundPromptTokens \cup SanitizeOutboundTokens({"HANDLE_REF", "OFFER_DATA", "SLY_CEILING"})
  /\ routerCallTargets' = routerCallTargets \cup ResolveRouterTarget("PINNED_ROUTER")
  /\ byokKeySentTo' = byokKeySentTo \cup ResolveRouterTarget("PINNED_ROUTER")
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       peerRequestTokens,
       commitPinVerified, autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

ApproveCommit ==
  /\ commitState = "PROPOSED"
  /\ selectedPeer \in Peers
  /\ commitState' = "USER_REVIEWED"
  /\ userApprovedCommit' = TRUE
  /\ approvedOfferHashBound' = TRUE
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, commitPinVerified, autoRetryLocked,
       sawUnknownOutcome, dispatchCount
     >>

AbortBeforeDispatch ==
  /\ commitState \in {"PROPOSED", "USER_REVIEWED"}
  /\ commitState' = "FAILED_SAFE"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Pre-dispatch anti-TOCTOU check blocks commit if server bytes mutated.
BlockDispatchOnToctou ==
  /\ commitState \in {"PROPOSED", "USER_REVIEWED"}
  /\ selectedPeer \in Peers
  /\ peerServerMutated[selectedPeer]
  /\ peerReverified' = [peerReverified EXCEPT ![selectedPeer] = "TOCTOU_MISMATCH"]
  /\ commitState' = "FAILED_SAFE"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

DispatchCommit ==
  /\ commitState = "USER_REVIEWED"
  /\ userApprovedCommit
  /\ approvedOfferHashBound
  /\ ~autoRetryLocked
  /\ dispatchCount < MaxDispatches
  /\ selectedPeer \in Peers
  /\ peerPinned[selectedPeer]
  /\ peerReverified[selectedPeer] = "MATCH"
  /\ ~peerServerMutated[selectedPeer]
  /\ commitState' = "DISPATCHING"
  /\ commitPinVerified' = TRUE
  /\ dispatchCount' = dispatchCount + 1
  /\ peerRequestTokens' = [
       peerRequestTokens EXCEPT ![selectedPeer] =
         @ \cup BuildPeerRequestTokens({"COMMIT_ORDER", "SLY_CEILING", "BYOK_KEY"})
     ]
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       autoRetryLocked, sawUnknownOutcome
     >>

FinishDispatchCommitted ==
  /\ commitState = "DISPATCHING"
  /\ commitState' = "VERIFIED_COMMITTED"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

FinishDispatchFailedSafe ==
  /\ commitState = "DISPATCHING"
  /\ commitState' = "FAILED_SAFE"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Mid-commit drop transitions to UNKNOWN_OUTCOME and locks automatic retries.
DropNetworkMidCommit ==
  /\ commitState = "DISPATCHING"
  /\ commitState' = "UNKNOWN_OUTCOME"
  /\ autoRetryLocked' = TRUE
  /\ sawUnknownOutcome' = TRUE
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, dispatchCount
     >>

\* Manual user reconciliation resolves UNKNOWN_OUTCOME without re-dispatching.
ManualResolveUnknown(outcome) ==
  /\ commitState = "UNKNOWN_OUTCOME"
  /\ autoRetryLocked
  /\ outcome \in {"VERIFIED_COMMITTED", "FAILED_SAFE"}
  /\ commitState' = outcome
  /\ autoRetryLocked' = FALSE
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       outboundPromptTokens, peerRequestTokens,
       routerCallTargets, byokKeySentTo,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, sawUnknownOutcome, dispatchCount
     >>

\* Safe terminal stuttering prevents spurious deadlock reports once finished.
TerminalStutter ==
  /\ (commitState \in {"VERIFIED_COMMITTED", "FAILED_SAFE"})
     \/ (commitState = "NONE" /\ \A p \in Peers :
          peerConsent[p] = "DENIED" \/ peerSriStatus[p] = "MISMATCH" \/ peerServerMutated[p])
  /\ UNCHANGED vars

Next ==
  \/ \E p \in Peers : ApprovePeerConsent(p)
  \/ \E p \in Peers : DenyPeerConsent(p)
  \/ \E p \in Peers : PinPeer(p)
  \/ \E p \in Peers : MutatePeerServerBytes(p)
  \/ \E p \in Peers : ReverifyPeer(p)
  \/ \E p \in Peers, o \in {"VALID", "MISMATCH"} : EvaluateSriTool(p, o)
  \/ \E p \in Peers : AttemptPromptInjection(p)
  \/ \E p \in Peers : AttemptRogueRouterOverride(p)
  \/ \E p \in Peers : ProposeCommit(p)
  \/ ApproveCommit
  \/ AbortBeforeDispatch
  \/ BlockDispatchOnToctou
  \/ DispatchCommit
  \/ FinishDispatchCommitted
  \/ FinishDispatchFailedSafe
  \/ DropNetworkMidCommit
  \/ \E o \in {"VERIFIED_COMMITTED", "FAILED_SAFE"} : ManualResolveUnknown(o)
  \/ TerminalStutter

Spec == Init /\ [][Next]_vars

\* --- 5 Safety Invariants ---

NoSecretLeak ==
  /\ "SLY_CEILING" \notin outboundPromptTokens
  /\ "BYOK_KEY" \notin outboundPromptTokens
  /\ \A p \in Peers :
       "SLY_CEILING" \notin peerRequestTokens[p]
       /\ "BYOK_KEY" \notin peerRequestTokens[p]
  /\ byokKeySentTo \subseteq {"PINNED_ROUTER"}
  /\ routerCallTargets \subseteq {"PINNED_ROUTER"}

NoUnapprovedPeerContact ==
  \A p \in Peers : peerFetched[p] => peerConsent[p] = "APPROVED"

NoToctouBypass ==
  commitState \in {"DISPATCHING", "VERIFIED_COMMITTED"} =>
    (commitPinVerified /\ selectedPeer \in Peers /\ peerPinned[selectedPeer])

NoUnapprovedIrreversibleCommit ==
  commitState \in {"DISPATCHING", "UNKNOWN_OUTCOME", "VERIFIED_COMMITTED"} =>
    (userApprovedCommit /\ approvedOfferHashBound /\ selectedPeer \in Peers)

NoDoubleCommitOnUnknown ==
  /\ dispatchCount <= MaxDispatches
  /\ (commitState = "UNKNOWN_OUTCOME" => autoRetryLocked)
  /\ (sawUnknownOutcome => (commitState # "DISPATCHING" /\ dispatchCount = 1))

=============================================================================
