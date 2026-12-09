import { config } from "../../config";

export interface SmsDriver {
  send(toPhone: string, message: string): Promise<{ ok: boolean; providerId?: string }>;
}

class ConsoleSmsDriver implements SmsDriver {
  async send(toPhone: string, message: string) {
    if (config.APP_ENV !== "test") {
      console.log(`[SMS:console] to=${toPhone} msg="${message}"`);
    }
    return { ok: true, providerId: `console-${Date.now()}` };
  }
}

class TextBeeSmsDriver implements SmsDriver {
  async send(toPhone: string, message: string) {
    if (!config.SMS_TEXTBEE_BASE_URL || !config.SMS_TEXTBEE_API_KEY) {
      console.warn("[SMS:textbee] missing config, falling back to console");
      return new ConsoleSmsDriver().send(toPhone, message);
    }
    // Stub ready for TextBee gateway endpoint
    console.log(`[SMS:textbee] dispatch to=${toPhone} len=${message.length}`);
    return { ok: true, providerId: `textbee-${Date.now()}` };
  }
}

export function getSmsDriver(): SmsDriver {
  return config.SMS_DRIVER === "textbee" ? new TextBeeSmsDriver() : new ConsoleSmsDriver();
}
