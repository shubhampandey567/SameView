import { test as base } from "@playwright/test";
import { createGuardedSenderContext } from "./senderContext.js";

export const test = base.extend({
  context: async ({ browser, contextOptions, httpCredentials, clientCertificates, storageState, extraHTTPHeaders,
    locale, timezoneId, viewport }, use) => {
    const context = await createGuardedSenderContext(browser, {
      ...contextOptions,
      ...(httpCredentials !== undefined && { httpCredentials }),
      ...(clientCertificates !== undefined && { clientCertificates }),
      ...(storageState !== undefined && { storageState }),
      ...(extraHTTPHeaders !== undefined && { extraHTTPHeaders }),
      ...(locale !== undefined && { locale }),
      ...(timezoneId !== undefined && { timezoneId }),
      ...(viewport !== undefined && { viewport }),
    });
    try {
      await use(context);
    } finally {
      await context.close();
    }
  },
});
export { expect } from "@playwright/test";
