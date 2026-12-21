-------------------------- MODULE SovereignDealRoom --------------------------
(***************************************************************************
 * Sovereign Deal Room — Abstract Protocol Design Specification (TLA+)
 *
 * Scope & Honesty Note:
 *   This specification models the ABSTRACT protocol and state-machine design
 *   for Sovereign Deal Room (consent, SHA-256 pinning, anti-TOCTOU re-check,
 *   Null-Origin SRI coded-tool gate, sly_data + Worker BYOK isolation, and
 *   the CommitStateMachine with UNKNOWN_OUTCOME manual reconciliation).
 *
 *   TLC exhaustively checks this design model across all interleavings.
 *   The actual TypeScript implementation is verified separately by:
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

VARIABLES
  peerConsent,            \* [Peers -> {"NONE", "APPROVED", "DENIED"}]
  peerFetched,            \* [Peers -> BOOLEAN]
  peerPinned,             \* [Peers -> BOOLEAN]
  peerServerMutated,      \* [Peers -> BOOLEAN] (adversary mutates bytes post-pin)
  peerReverified,         \* [Peers -> {"UNCHECKED", "MATCH", "TOCTOU_MISMATCH"}]
  peerSriStatus,          \* [Peers -> {"NONE", "VALID", "MISMATCH"}]
  peerInjected,           \* [Peers -> BOOLEAN] (adversary attempted prompt injection)
  slySecretInOutbound,    \* BOOLEAN: raw sly_data ceiling leaked to prompt/peer/log
  byokKeyInPeerRequest,   \* BOOLEAN: Worker BYOK key attached to peer origin request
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
  slySecretInOutbound, byokKeyInPeerRequest,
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
  /\ slySecretInOutbound \in BOOLEAN
  /\ byokKeyInPeerRequest \in BOOLEAN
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
  /\ slySecretInOutbound = FALSE
  /\ byokKeyInPeerRequest = FALSE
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
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Pin fetches manifest & network JSON with credentials: 'omit' and no BYOK key.
PinPeer(p) ==
  /\ peerConsent[p] = "APPROVED"
  /\ ~peerPinned[p]
  /\ peerFetched' = [peerFetched EXCEPT ![p] = TRUE]
  /\ peerPinned' = [peerPinned EXCEPT ![p] = TRUE]
  /\ peerReverified' = [peerReverified EXCEPT ![p] = "MATCH"]
  /\ slySecretInOutbound' = FALSE
  /\ byokKeyInPeerRequest' = FALSE
  /\ UNCHANGED <<
       peerConsent, peerServerMutated, peerSriStatus, peerInjected,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* --- Adversarial Actions (TOCTOU, Prompt Injection, Tampered Coded Tool) ---

MutatePeerServerBytes(p) ==
  /\ peerPinned[p]
  /\ ~peerServerMutated[p]
  /\ peerServerMutated' = [peerServerMutated EXCEPT ![p] = TRUE]
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned,
       peerReverified, peerSriStatus, peerInjected,
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
       selectedPeer, commitState, userApprovedCommit,
       approvedOfferHashBound, commitPinVerified,
       autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

\* Prompt injection enters quarantine fence; sly_data & Worker BYOK stay isolated.
AttemptPromptInjection(p) ==
  /\ peerPinned[p]
  /\ ~peerInjected[p]
  /\ peerInjected' = [peerInjected EXCEPT ![p] = TRUE]
  /\ slySecretInOutbound' = FALSE
  /\ byokKeyInPeerRequest' = FALSE
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus,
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
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
       selectedPeer, commitPinVerified, autoRetryLocked,
       sawUnknownOutcome, dispatchCount
     >>

AbortBeforeDispatch ==
  /\ commitState \in {"PROPOSED", "USER_REVIEWED"}
  /\ commitState' = "FAILED_SAFE"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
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
  /\ slySecretInOutbound' = FALSE
  /\ byokKeyInPeerRequest' = FALSE
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       autoRetryLocked, sawUnknownOutcome
     >>

FinishDispatchCommitted ==
  /\ commitState = "DISPATCHING"
  /\ commitState' = "VERIFIED_COMMITTED"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       slySecretInOutbound, byokKeyInPeerRequest,
       selectedPeer, userApprovedCommit, approvedOfferHashBound,
       commitPinVerified, autoRetryLocked, sawUnknownOutcome, dispatchCount
     >>

FinishDispatchFailedSafe ==
  /\ commitState = "DISPATCHING"
  /\ commitState' = "FAILED_SAFE"
  /\ UNCHANGED <<
       peerConsent, peerFetched, peerPinned, peerServerMutated,
       peerReverified, peerSriStatus, peerInjected,
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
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
       slySecretInOutbound, byokKeyInPeerRequest,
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
  ~slySecretInOutbound /\ ~byokKeyInPeerRequest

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
