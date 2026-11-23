/**
 * Email delivery boundary. The dev implementation logs to the console and is
 * structurally impossible to enable in production; a real Iranian provider
 * adapter will implement this same interface later.
 */
export interface EmailProvider {
  sendPasswordReset(email: string, resetUrl: string): Promise<void>;
  sendExistingAccountNotice(email: string): Promise<void>;
}

class ConsoleEmailProvider implements EmailProvider {
  sendPasswordReset(email: string, resetUrl: string): Promise<void> {
    console.info(`[dev-email] password reset for ${email}: ${resetUrl}`);
    return Promise.resolve();
  }

  sendExistingAccountNotice(email: string): Promise<void> {
    console.info(
      `[dev-email] signup attempted with existing account: ${email}`,
    );
    return Promise.resolve();
  }
}

export function getEmailProvider(): EmailProvider {
  const kind = process.env.EMAIL_PROVIDER ?? "console";
  if (kind === "console") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "ConsoleEmailProvider must never run in production; configure a real provider.",
      );
    }
    return new ConsoleEmailProvider();
  }
  throw new Error(`Unknown EMAIL_PROVIDER: ${kind}`);
}
