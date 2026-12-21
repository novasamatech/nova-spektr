import { type Locator, type Page, type TestInfo } from '@playwright/test';

/**
 * `captureEvidence` of `releaseEvidence.ts`, but the screenshot is written to
 * the test's output folder and attached by path: the release report
 * (`scripts/release-tests/report.mjs`) collects attachments that have a file
 * and leaves inline ones out.
 */
export const captureEvidence = async (
  page: Page,
  testInfo: TestInfo,
  label: string,
  target?: Locator,
): Promise<void> => {
  const index = testInfo.attachments.filter((attachment) => attachment.name.startsWith('evidence: ')).length + 1;
  const path = testInfo.outputPath(`evidence-${String(index).padStart(2, '0')}.png`);

  if (target) {
    await target.screenshot({ path });
  } else {
    await page.screenshot({ path, fullPage: false });
  }

  await testInfo.attach(`evidence: ${label}`, { path, contentType: 'image/png' });
};
