import { type Locator, type Page, type TestInfo } from '@playwright/test';

export type ReleaseCase = {
  /** Stable case id shown in the report, e.g. `R213-A01`. */
  id: string;
  /** Pull request the case checks, e.g. `#6086`. */
  pr: string;
  /** The expected behaviour, one sentence. */
  expected: string;
  /**
   * A known product defect that makes the case fail until it is fixed: where
   * the fix is tracked (a pull request, or "fix in progress"). The report shows
   * it next to the result; the case keeps asserting the expected behaviour.
   */
  defect?: string;
};

/**
 * Records the case metadata on the test so the release report can group and
 * describe it. Call once at the start of a test.
 */
export const describeReleaseCase = (testInfo: TestInfo, releaseCase: ReleaseCase): void => {
  testInfo.annotations.push(
    { type: 'case', description: releaseCase.id },
    { type: 'pr', description: releaseCase.pr },
    { type: 'expected', description: releaseCase.expected },
  );
  if (releaseCase.defect) {
    testInfo.annotations.push({ type: 'defect', description: releaseCase.defect });
  }
};

/**
 * Takes a screenshot of the page (or of one element) and attaches it to the
 * test under `label`. The release report shows these in the order they were
 * taken.
 */
export const captureEvidence = async (
  page: Page,
  testInfo: TestInfo,
  label: string,
  target?: Locator,
): Promise<void> => {
  const body = target ? await target.screenshot() : await page.screenshot({ fullPage: false });

  await testInfo.attach(`evidence: ${label}`, { body, contentType: 'image/png' });
};
