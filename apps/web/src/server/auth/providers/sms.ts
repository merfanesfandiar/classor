/**
 * SMS boundary for the future phone+OTP login (the norm for Iranian users).
 * The dev implementation logs the code and cannot be enabled in production.
 * No flow uses SMS yet; the interface exists so OTP login is a provider swap.
 */
export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

class ConsoleSmsProvider implements SmsProvider {
  sendOtp(phone: string, code: string): Promise<void> {
    console.info(`[dev-sms] OTP for ${phone}: ${code}`);
    return Promise.resolve();
  }
}

export function getSmsProvider(): SmsProvider {
  const kind = process.env.SMS_PROVIDER ?? "console";
  if (kind === "console") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "ConsoleSmsProvider must never run in production; configure a real provider.",
      );
    }
    return new ConsoleSmsProvider();
  }
  throw new Error(`Unknown SMS_PROVIDER: ${kind}`);
}
