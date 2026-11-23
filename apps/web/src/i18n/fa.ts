/**
 * Central Persian string catalog — the only place user-visible text lives.
 * Typed keys; no hardcoded strings in components or handlers.
 */
export const fa = {
  brand: {
    name: "کلاسور",
    tagline: "جزوه‌های تمیز، از دلِ کلاس.",
  },
  common: {
    loading: "کمی صبر کن…",
    retry: "دوباره تلاش کن",
    save: "ذخیره",
    cancel: "انصراف",
    close: "بستن",
    back: "بازگشت",
    soon: "به‌زودی",
    skipToContent: "رفتن به محتوای اصلی",
  },
  errors: {
    internal: "مشکلی از سمت ما پیش آمد. کمی بعد دوباره تلاش کن.",
    validation: "ورودی‌ها معتبر نیستند. فرم را بررسی کن.",
    rateLimited: "تلاش‌های زیادی در مدت کوتاه داشتی. کمی بعد دوباره امتحان کن.",
    lockedOut:
      "به‌خاطر تلاش‌های ناموفق زیاد، ورود موقتاً قفل شده. کمی بعد دوباره امتحان کن.",
    forbiddenOrigin: "این درخواست معتبر نیست. صفحه را دوباره بارگذاری کن.",
    unauthorized: "برای این کار باید وارد حسابت شوی.",
    offline: "اتصال اینترنت برقرار نیست.",
  },
  auth: {
    emailLabel: "ایمیل",
    emailPlaceholder: "you@example.com",
    passwordLabel: "رمز عبور",
    newPasswordLabel: "رمز عبور تازه",
    signupTitle: "ساخت حساب",
    signupSubtitle: "چند ثانیه تا اولین جزوه‌ات فاصله داری.",
    signupSubmit: "ساخت حساب",
    signupDone:
      "اگر این ایمیل قبلاً ثبت نشده باشد، حسابت ساخته شد. در غیر این صورت، ایمیلی با راهنمای ورود برایت می‌فرستیم.",
    loginTitle: "ورود",
    loginSubtitle: "خوش برگشتی.",
    loginSubmit: "ورود",
    invalidCredentials: "ایمیل یا رمز عبور درست نیست.",
    logout: "خروج",
    logoutAll: "خروج از همهٔ دستگاه‌ها",
    forgotTitle: "بازیابی رمز عبور",
    forgotSubtitle: "ایمیلت را بزن تا لینک بازیابی بفرستیم.",
    forgotSubmit: "فرستادن لینک بازیابی",
    forgotDone:
      "اگر حسابی با این ایمیل وجود داشته باشد، لینک بازیابی تا چند دقیقهٔ دیگر می‌رسد.",
    resetTitle: "رمز عبور تازه",
    resetSubtitle: "یک رمز عبور تازه انتخاب کن.",
    resetSubmit: "تغییر رمز عبور",
    resetDone: "رمز عبورت عوض شد و وارد حسابت شدی.",
    resetInvalid: "لینک بازیابی معتبر نیست یا منقضی شده. دوباره درخواست بده.",
    haveAccount: "حساب داری؟",
    noAccount: "حساب نداری؟",
    goLogin: "وارد شو",
    goSignup: "حساب بساز",
    goForgot: "رمزت را فراموش کرده‌ای؟",
    passwordTooShort: "رمز عبور باید حداقل ۸ نویسه باشد.",
    passwordTooLong: "رمز عبور باید حداکثر ۱۲۸ نویسه باشد.",
    passwordTooCommon: "این رمز عبور خیلی رایج است؛ رمز دیگری انتخاب کن.",
    passwordAllDigits: "رمز عبور نباید فقط عدد باشد.",
    emailInvalid: "ایمیل معتبر نیست.",
  },
  theme: {
    label: "پوسته",
    system: "هماهنگ با دستگاه",
    light: "روشن",
    dark: "تاریک",
  },
  dashboard: {
    title: "داشبورد",
    welcome: "خوش آمدی",
    emptyTitle: "هنوز کلاسی ضبط نکرده‌ای",
    emptyBody: "اولین ضبطت را بارگذاری کن تا جزوه‌اش را بسازیم.",
    emptyAction: "بارگذاری ضبط",
    classes: "کلاس‌ها",
    account: "حساب",
    home: "خانه",
  },
  landing: {
    heroTitle: "کلاس را ضبط کن، جزوه‌اش با ما.",
    heroBody:
      "کلاسور صدای جلسه را می‌گیرد و آن را به جزوه‌ای تمیز و ساخت‌یافته تبدیل می‌کند؛ با تیتر، فرمول و عکس‌های تخته.",
    cta: "ساخت حساب",
    sampleLabel: "نمونهٔ جزوه",
    step1: "ضبط کن",
    step1Body: "با گوشی، تمام جلسه را ضبط کن.",
    step2: "بارگذاری کن",
    step2Body: "فایل صوتی و عکس تخته را بفرست.",
    step3: "جزوه بگیر",
    step3Body: "جزوهٔ تمیز و ساخت‌یافته تحویل بگیر.",
    honestNote: "کلاسور در حال ساخت است؛ این نسخهٔ پایهٔ محصول است.",
  },
  design: {
    title: "پیش‌نمایش طراحی",
    subtitle: "همهٔ کامپوننت‌ها در همهٔ حالت‌ها، در هر دو تم.",
  },
  offline: {
    title: "آفلاین هستی",
    body: "اتصال اینترنت برقرار نیست. صفحه‌های عمومی را نشان می‌دهیم؛ بقیهٔ کارها وقتی برگشتی.",
    action: "تلاش دوباره",
  },
  install: {
    title: "نصب کلاسور",
    android: "نصب برنامه",
    iosTitle: "نصب روی آیفون",
    iosBody:
      "در Safari، دکمهٔ اشتراک‌گذاری را بزن و «Add to Home Screen» را انتخاب کن.",
  },
} as const;

export type Catalog = typeof fa;
