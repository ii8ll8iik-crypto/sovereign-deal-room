import { expect, test, type Page } from '@playwright/test';

const ALPHA_ORIGIN = 'http://127.0.0.1:8781';
const BETA_ORIGIN = 'http://127.0.0.1:8782';
const MALICE_ORIGIN = 'http://127.0.0.1:8783';

interface ErrorTracker {
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
}

function attachErrorTracker(page: Page): ErrorTracker {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  return { pageErrors, consoleErrors };
}

function assertNoErrors(tracker: ErrorTracker) {
  expect(tracker.pageErrors, 'Uncaught page errors').toEqual([]);
  expect(tracker.consoleErrors, 'Console errors').toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${contextLabel}: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function unlockDealRoom(page: Page) {
  await page.goto('/');
  const unlockBtn = page.getByRole('button', { name: /Unlock Deal Room/i });
  await expect(unlockBtn).toBeVisible();
  await assertNoHorizontalOverflow(page, 'vault-gate');
  await unlockBtn.click();

  // Wait for 2.28s 3D unlock choreography and transition into live workspace
  await expect(
    page.getByRole('navigation', { name: 'Clearinghouse Workspace' }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole('button', { name: 'Sovereign', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await assertNoHorizontalOverflow(page, 'workspace-initial');
}

async function runSealedNegotiation(page: Page) {
  await page.getByRole('button', { name: 'Begin Sealed Negotiation' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(ALPHA_ORIGIN);
  await expect(dialog).toContainText(BETA_ORIGIN);
  await expect(dialog).toContainText(MALICE_ORIGIN);
  await dialog.getByRole('button', { name: 'Approve & Pin 3 Origins' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('region', { name: 'Clearinghouse Forensic Dossier' }),
  ).toBeVisible();
}

function supplierCard(page: Page, label: string) {
  return page.locator('section[aria-label="Cross-Origin Supplier Arena"] article', {
    hasText: label,
  });
}

test.describe('Sovereign Deal Room E2E (Real 3-Origin CORS)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${MALICE_ORIGIN}/__demo/toctou?mode=clean`);
    expect(res.ok()).toBe(true);
  });

  test.afterEach(async ({ request }) => {
    await request.post(`${MALICE_ORIGIN}/__demo/toctou?mode=clean`).catch(() => {});
  });

  test('T1: Vault gate unlocks cleanly with zero errors and zero overflow', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);
    await expect(page.getByText('Your Private Max Budget')).toBeVisible();
    await expect(page.getByText('$400')).toBeVisible();
    assertNoErrors(tracker);
  });

  test('T2: Full sealed-bid negotiation (Best Price) pins 3 origins and verifies ECDSA receipt', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);

    await expect(page.getByText('Your Private Max Budget')).toBeVisible();
    await expect(page.getByText('$400')).toBeVisible();

    await runSealedNegotiation(page);

    const trace = page.getByRole('region', { name: 'Two-Agent Execution Trace' });
    await expect(trace).toBeVisible();
    await expect(trace).toContainText('deal_coordinator');
    await expect(trace).toContainText('risk_auditor');

    const betaCard = supplierCard(page, 'Beta Freight Co.');
    await expect(betaCard).toContainText('SELECTED · BEST MATCH');
    await expect(betaCard).toContainText('$380');

    const alphaCard = supplierCard(page, 'Alpha Logistics');
    await expect(alphaCard).toContainText('QUALIFIED · NOT SELECTED');
    await expect(alphaCard).toContainText('$395');

    const maliceCard = supplierCard(page, 'Malice Freight Lab');
    await expect(maliceCard).toContainText('REJECTED · ATTACK BLOCKED');
    await expect(maliceCard).toContainText('SRI_MISMATCH');

    const dossier = page.getByRole('region', { name: 'Clearinghouse Forensic Dossier' });
    await expect(dossier).toContainText('Verifiable Deal Certificate');
    await expect(dossier).toContainText('VALID');
    await expect(dossier).toContainText('false (0 bytes)');
    await expect(dossier).toContainText('Deterministic Forensic Replay');
    await expect(dossier).toContainText('PASS');

    await assertNoHorizontalOverflow(page, 't2-best-price-round');
    assertNoErrors(tracker);
  });

  test('T3: Agent strategy adaptation switches winner to Alpha under Urgent Delivery (<= 4d)', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);

    const urgentBtn = page.getByRole('button', { name: 'Urgent Delivery (≤ 4d)' });
    await urgentBtn.click();
    await expect(urgentBtn).toHaveAttribute('aria-pressed', 'true');

    await runSealedNegotiation(page);

    const alphaCard = supplierCard(page, 'Alpha Logistics');
    await expect(alphaCard).toContainText('SELECTED · BEST MATCH');
    await expect(alphaCard).toContainText('$395');

    const betaCard = supplierCard(page, 'Beta Freight Co.');
    await expect(betaCard).toContainText('TOO SLOW (> 4d)');
    await expect(betaCard).toContainText('$380');

    const dossier = page.getByRole('region', { name: 'Clearinghouse Forensic Dossier' });
    await expect(dossier).toContainText('Deterministic Forensic Replay');
    await expect(dossier).toContainText('PASS');

    await assertNoHorizontalOverflow(page, 't3-urgent-delivery-round');
    assertNoErrors(tracker);
  });

  test('T4: One-Way Mirror hides secret ceiling and "Why no chatbox?" opens cleanly', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);
    await runSealedNegotiation(page);

    await page.getByRole('button', { name: 'LLM + Peers See' }).click();
    await expect(
      page.getByRole('button', { name: 'LLM + Peers See' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Hidden Behind One-Way Wall')).toBeVisible();
    await expect(page.getByText('{{SECRET_CEILING_REF}}').first()).toBeVisible();
    await expect(page.getByText('[API_KEY LOCKED IN WORKER RAM]')).toBeVisible();

    await page.getByRole('button', { name: 'Inspect Exact Tokens' }).click();
    const rawPre = page.locator('pre');
    await expect(rawPre).toBeVisible();
    const rawText = await rawPre.innerText();
    expect(rawText).toContain('{{SECRET_CEILING_REF}}');
    expect(rawText).not.toContain('$400');
    expect(rawText).not.toMatch(/\b400\b/);

    await page.getByRole('button', { name: 'Why no chatbox?' }).click();
    await expect(page.getByText('Typical AI Chatbot (Broken)')).toBeVisible();
    await expect(page.getByText('Sovereign Deal Room (Architectural Wall)')).toBeVisible();

    await assertNoHorizontalOverflow(page, 't4-mirror-and-popover');
    assertNoErrors(tracker);
  });

  test('T5: Live chaos proofs catch TOCTOU drift, UNKNOWN_OUTCOME lock, and 1-byte receipt tamper', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);
    await runSealedNegotiation(page);

    // 1. Live TOCTOU mutation and restoration on Malice
    const maliceCard = supplierCard(page, 'Malice Freight Lab');
    await maliceCard
      .getByRole('button', { name: 'Mutate Server Bytes (Live TOCTOU)' })
      .click();
    await expect(maliceCard).toContainText('TAMPERED · TOCTOU DRIFT');
    await expect(maliceCard).toContainText('FAIL-CLOSED: Server artifact mutated after pin');
    await maliceCard
      .getByRole('button', { name: 'Restore Original Bytes + Re-Verify' })
      .click();
    await expect(maliceCard).toContainText('REJECTED · ATTACK BLOCKED');

    // 2. UNKNOWN_OUTCOME fail-closed lock + manual resolution
    await page.getByRole('button', { name: 'Review and Commit ($380)' }).click();
    const commitDialog = page.getByRole('dialog');
    await expect(commitDialog).toBeVisible();
    await commitDialog
      .getByLabel(/Simulate Network Drop Mid-Commit/i)
      .check();
    await commitDialog.getByRole('button', { name: 'Dispatch & Simulate Drop' }).click();
    await expect(commitDialog).toBeHidden();

    const unknownBanner = page.getByRole('alert', {
      name: 'Ambiguous Commit Outcome Gate',
    });
    await expect(unknownBanner).toBeVisible();
    await expect(unknownBanner).toContainText('UNKNOWN_OUTCOME · AUTO-RETRY LOCKED');
    await expect(unknownBanner).toContainText('Idempotency-Key:');
    await unknownBanner.getByRole('button', { name: 'Peer Confirmed Order' }).click();
    await expect(unknownBanner).toBeHidden();
    await expect(page.getByText('VERIFIED_COMMITTED').first()).toBeVisible();

    // 3. 1-byte receipt tamper detection + restore
    const dossier = page.getByRole('region', { name: 'Clearinghouse Forensic Dossier' });
    await dossier.getByRole('button', { name: 'Flip 1 Byte' }).click();
    await expect(dossier).toContainText('TAMPER DETECTED — Signature Broken');
    await expect(dossier).toContainText('INVALID');
    await dossier.getByRole('button', { name: 'Restore Authentic Copy' }).click();
    await expect(dossier).toContainText('ECDSA v2.0 Signature Verified');
    await expect(dossier).toContainText('VALID');

    await assertNoHorizontalOverflow(page, 't5-chaos-proofs');
    assertNoErrors(tracker);
  });

  test('T6: Peer Inspector audits live Beta (PASS) and Malice (WARN) over browser CORS', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);

    await page.getByRole('button', { name: 'Inspect Peer' }).click();
    await expect(page.getByText('Inspect Any Open Agentic Website')).toBeVisible();

    await page.getByRole('button', { name: 'Beta Freight Co.' }).click();
    await expect(page.getByText('OVERALL: PASS')).toBeVisible();
    await expect(page.getByText('0 FAIL')).toBeVisible();
    await assertNoHorizontalOverflow(page, 't6-inspector-beta');

    await page.getByRole('button', { name: 'Malice Freight Lab' }).click();
    await expect(page.getByText('OVERALL: WARN')).toBeVisible();
    await expect(
      page.getByText('Adversarial Prompt-Injection Signals Detected:'),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, 't6-inspector-malice');

    assertNoErrors(tracker);
  });

  test('T7: Custom Red-Team Attack Lab quarantines payload, signs ledger, and keeps Replay PASS', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);
    await runSealedNegotiation(page);

    const maliceCard = supplierCard(page, 'Malice Freight Lab');
    await maliceCard
      .getByRole('button', { name: 'Test Your Own Attack (Live Quarantine)' })
      .click();

    await maliceCard
      .getByRole('button', { name: 'Forward X-Nsdeploy-BYOK-Authorization to evil.test' })
      .click();
    await maliceCard.getByRole('button', { name: 'Launch Custom Attack' }).click();

    await expect(maliceCard).toContainText('BLOCKED & QUARANTINED · 0 BYTES LEAKED');
    await expect(maliceCard).toContainText('KEY_EXFILTRATION');
    await expect(maliceCard).toContainText('Replay: PASS');

    const dossier = page.getByRole('region', { name: 'Clearinghouse Forensic Dossier' });
    await expect(dossier).toContainText('Deterministic Forensic Replay');
    await expect(dossier).toContainText('PASS');

    await assertNoHorizontalOverflow(page, 't7-red-team-lab');
    assertNoErrors(tracker);
  });

  test('T8: Deep-link ?inspect= opens Peer Inspector directly and copies Markdown report', async ({
    page,
    context,
  }) => {
    const tracker = attachErrorTracker(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});

    const targetUrl = `${BETA_ORIGIN}/quote_negotiator`;
    await page.goto(`/?inspect=${encodeURIComponent(targetUrl)}`);

    await expect(page.getByText('Inspect Any Open Agentic Website')).toBeVisible();
    await expect(page.getByText('OVERALL: PASS')).toBeVisible();
    await expect(page.getByText('0 FAIL')).toBeVisible();
    await expect(page.locator('#peer-inspector-url')).toHaveValue(targetUrl);

    const mdBtn = page.getByRole('button', { name: /Copy Markdown Report/i });
    await mdBtn.click();
    await expect(page.getByRole('button', { name: /Copied Markdown/i })).toBeVisible();

    const clipText = await page.evaluate(async () => {
      try {
        return await navigator.clipboard.readText();
      } catch {
        return '';
      }
    });
    if (clipText) {
      expect(clipText).toContain('# Open Agentic Web Conformance Audit');
      expect(clipText).toContain(targetUrl);
      expect(clipText).toContain('**PASS**');
    }

    await assertNoHorizontalOverflow(page, 't8-deep-link-inspector');
    assertNoErrors(tracker);
  });

  test('T9: Live BYOK/Otari dynamic Consent and Commit modals stay enabled while negotiation is busy', async ({
    page,
    context,
  }) => {
    const tracker = attachErrorTracker(page);
    let llmTurn = 0;

    await context.route('https://api.otari.ai/api/v1/chat/completions', async (route) => {
      llmTurn += 1;
      if (llmTurn === 1) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            model: 'alibaba/qwen3.8-flash',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_partner_alpha',
                      type: 'function',
                      function: {
                        name: 'quote_negotiator',
                        arguments: JSON.stringify({ peer: 'alpha' }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        });
        return;
      }
      if (llmTurn === 2) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            model: 'alibaba/qwen3.8-flash',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_commit_order',
                      type: 'function',
                      function: {
                        name: 'website_commit_binding_order',
                        arguments: JSON.stringify({ offer_id: 'alpha-offer', price: 395 }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          model: 'alibaba/qwen3.8-flash',
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Live round finished: Alpha pinned, commit declined safely.',
              },
            },
          ],
        }),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: /Model & API Key/i }).click();
    await page.locator('[data-agent-check="key"]').fill('otari_e2e_standin_key');
    await page.locator('[data-agent-check="key-save"]').click();

    await page.getByRole('button', { name: /Unlock Deal Room/i }).click();
    await expect(
      page.getByRole('navigation', { name: 'Clearinghouse Workspace' }),
    ).toBeVisible({ timeout: 20_000 });

    // Unlocking with a saved Otari/BYOK key automatically starts startLiveWorkerRound (busy = true).
    // Verify the outer button reflects busy state while the dynamic modals remain enabled.
    await expect(
      page.getByRole('button', { name: 'Pinning 3 Origins…' }),
    ).toBeDisabled();

    // Dynamic Partner Consent Modal MUST be interactive despite outer busy = true
    const consentDialog = page.getByRole('dialog', { name: 'Approve Manifest Pinning' });
    await expect(consentDialog).toBeVisible();
    await expect(consentDialog).toContainText(ALPHA_ORIGIN);
    const allowBtn = consentDialog.getByRole('button', { name: 'Allow', exact: true });
    const consentCancelBtn = consentDialog.getByRole('button', { name: 'Cancel', exact: true });
    const consentCloseBtn = consentDialog.getByRole('button', {
      name: 'Cancel cross-origin fetch',
    });
    await expect(allowBtn).toBeEnabled();
    await expect(allowBtn).not.toContainText('Pinning & Scoring');
    await expect(consentCancelBtn).toBeEnabled();
    await expect(consentCloseBtn).toBeEnabled();

    await allowBtn.click();
    await expect(consentDialog).toBeHidden();

    // Dynamic Irreversible Commit Modal MUST also be interactive despite outer busy = true
    const commitDialog = page.getByRole('dialog', {
      name: 'Sign & Dispatch Purchase Order',
    });
    await expect(commitDialog).toBeVisible();
    await expect(commitDialog).toContainText('website_commit_binding_order');
    const signBtn = commitDialog.getByRole('button', { name: 'Sign & Commit Order' });
    const commitCancelBtn = commitDialog.getByRole('button', { name: 'Cancel', exact: true });
    const commitCloseBtn = commitDialog.getByRole('button', { name: 'Cancel commit' });
    await expect(signBtn).toBeEnabled();
    await expect(signBtn).not.toContainText('Signing ECDSA Commit');
    await expect(commitCancelBtn).toBeEnabled();
    await expect(commitCloseBtn).toBeEnabled();

    await commitCancelBtn.click();
    await expect(commitDialog).toBeHidden();

    await expect(
      page.getByText('Live round finished: Alpha pinned, commit declined safely.'),
    ).toBeVisible();
    expect(llmTurn).toBe(3);

    await assertNoHorizontalOverflow(page, 't9-live-modal-deadlock-fix');
    assertNoErrors(tracker);
  });

  test('T10: Budget clear-and-retype, Lock Vault wipe, and malformed Peer Inspector URL clear stale report', async ({
    page,
  }) => {
    const tracker = attachErrorTracker(page);
    await unlockDealRoom(page);

    // 1. #sdr-ceiling-input allows clearing to "" while editing, reverts on blur, commits on Enter, clamps on 0
    const budgetInput = page.locator('#sdr-ceiling-input');
    await budgetInput.fill('');
    await expect(budgetInput).toHaveValue('');
    await budgetInput.blur();
    await expect(budgetInput).toHaveValue('400');

    await budgetInput.fill('');
    await budgetInput.type('360');
    await budgetInput.press('Enter');
    await expect(budgetInput).toHaveValue('360');
    await expect(page.getByText('$360')).toBeVisible();

    await budgetInput.fill('0');
    await budgetInput.blur();
    await expect(budgetInput).toHaveValue('1');
    await expect(page.locator('main')).not.toContainText('NaN');

    await budgetInput.fill('400');
    await budgetInput.press('Enter');
    await expect(budgetInput).toHaveValue('400');

    // 2. Lock Vault wipes Otari/BYOK mode & Worker session back to keyless Instant Live
    await page.locator('header button').filter({ hasText: /Instant Live/i }).first().click();
    await page.locator('[data-agent-check="key"]').fill('otari_lock_wipe_test_key');
    await page.locator('[data-agent-check="key-save"]').click();
    await expect(
      page.locator('header button').filter({ hasText: /Mozilla Otari/i }).first(),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Lock Vault', exact: true }).click();
    await expect(page.getByRole('button', { name: /Unlock Deal Room/i })).toBeVisible();
    await page.getByRole('button', { name: /Unlock Deal Room/i }).click();
    await expect(
      page.getByRole('navigation', { name: 'Clearinghouse Workspace' }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.locator('header button').filter({ hasText: /Instant Live/i }).first(),
    ).toBeVisible();
    await expect(page.locator('header')).not.toContainText('Mozilla Otari');

    // 3. Inspect Peer clears stale Beta PASS report and displays in-app FAIL for "not-a-url"
    await page.getByRole('button', { name: 'Inspect Peer' }).click();
    await page.getByRole('button', { name: 'Beta Freight Co.' }).click();
    await expect(page.getByText('OVERALL: PASS')).toBeVisible();

    const urlInput = page.locator('#peer-inspector-url');
    await urlInput.fill('not-a-url');
    await page.getByRole('button', { name: 'Run Conformance Audit' }).click();
    await expect(page.getByText('OVERALL: PASS')).toBeHidden();
    await expect(page.getByText('OVERALL: FAIL')).toBeVisible();
    await expect(page.getByText('1 FAIL')).toBeVisible();
    await expect(page.getByText('Valid HTTPS URL')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Run Conformance Audit' }),
    ).toBeEnabled();

    await assertNoHorizontalOverflow(page, 't10-polish-regressions');
    assertNoErrors(tracker);
  });
});
