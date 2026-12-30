import { Hono } from "hono";

/**
 * Public pages the app stores ask for: privacy policy, terms of use and how to
 * delete an account (Google Play needs a web link for that). Arabic by
 * default, English with ?lang=en.
 *
 * DRAFT: the texts describe what the platform actually does, but the client
 * owns them (contract 4.6) and must approve them before release. The operator's
 * name and contact address come from LEGAL_OPERATOR and SUPPORT_EMAIL.
 */
type Lang = "ar" | "en";
type Section = { h: string; p: string[] };
type Page = { title: string; intro: string; sections: Section[] };
type Ctx = { operator: string; email: string };

export function legalRoutes(opts: { operator?: string; email?: string }) {
  const ctx = (lang: Lang): Ctx => ({
    operator: opts.operator ?? (lang === "ar" ? "مشغّل خدمة كفيل" : "the operator of Kafeel"),
    email: opts.email ?? (lang === "ar" ? "(عنوان التواصل)" : "(contact address)"),
  });
  const page = (build: (c: Ctx) => Record<Lang, Page>) => (lang: Lang) =>
    render(lang, build(ctx(lang))[lang]);

  const routes = {
    privacy: page(privacy),
    terms: page(terms),
    "delete-account": page(deleteAccount),
  };

  const app = new Hono();
  for (const [path, build] of Object.entries(routes)) {
    app.get(`/${path}`, (c) => {
      const lang: Lang = c.req.query("lang") === "en" ? "en" : "ar";
      c.header("cache-control", "public, max-age=3600");
      return c.html(build(lang));
    });
  }
  return app;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

function render(lang: Lang, page: Page) {
  const dir = lang === "ar" ? "rtl" : "ltr";
  const other =
    lang === "ar" ? { href: "?lang=en", label: "English" } : { href: "?", label: "العربية" };
  const body = page.sections
    .map((s) => `<h2>${esc(s.h)}</h2>${s.p.map((p) => `<p>${esc(p)}</p>`).join("")}`)
    .join("");
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)} · Kafeel</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;max-width:760px;margin:0 auto;padding:24px 16px 48px;line-height:1.7;color:#1f2937}
h1{color:#0F766E;font-size:1.6rem}h2{font-size:1.1rem;margin-top:1.6em}
a{color:#0F766E}.lang{float:inline-end}
</style>
</head>
<body>
<a class="lang" href="${other.href}">${other.label}</a>
<h1>${esc(page.title)}</h1>
<p>${esc(page.intro)}</p>
${body}
</body>
</html>`;
}

function privacy({ operator, email }: Ctx): Record<Lang, Page> {
  return {
    ar: {
      title: "سياسة الخصوصية",
      intro: `توضّح هذه السياسة البيانات التي تجمعها تطبيقات «كفيل» (تطبيق الكفيل، ويدخل منه مدير المنصة أيضاً، وتطبيق العاملة)، ولماذا، ومدة الاحتفاظ بها. الجهة المسؤولة عن البيانات: ${operator}. للتواصل: ${email}.`,
      sections: [
        {
          h: "البيانات التي نجمعها",
          p: [
            "بيانات الحساب: الاسم، والبريد الإلكتروني، واسم المستخدم إن وُجد، ولغة التطبيق. تُحفظ كلمة المرور مشفّرة ولا يمكن لأحد قراءتها. عند الدخول بحساب Google أو Apple نستلم الاسم والبريد الإلكتروني فقط.",
            "الاشتراك: حالة اشتراك الكفيل ومدته. الشراء والتجديد والإلغاء تتم عبر App Store أو Google Play، ونستلم منهما فقط ما يثبت الاشتراك ومدته. بيانات البطاقة لا تصل إلينا.",
            "الموقع (تطبيق العاملة فقط): هذا الهاتف تابع للكفيل أو للمكتب، وهو هاتف عمل داخلي وليس ملكاً للعاملة. بعد موافقة العاملة الصريحة، ولأن الهاتف ملك للكفيل، يجمع التطبيق موقع الهاتف في الخلفية، حتى عندما يكون التطبيق مغلقاً أو غير مستخدَم، ويرسله مرة كل 4 ساعات، ويظهر إشعار دائم على الهاتف ما دامت المشاركة فعّالة. يرى الكفيل المرتبط بها آخر موقع ووقته فقط، ولا يراه أحد غيره. على العاملة ألا تحفظ أي بيانات شخصية على هذا الهاتف، ولا نتحمّل مسؤولية أي بيانات شخصية تحفظها عليه. تُرسم الخريطة في تطبيق الكفيل من خدمة الخرائط OpenFreeMap، التي تستلم المنطقة المعروضة فقط، دون أي اسم أو حساب.",
            "الرواتب: ما يسجّله الكفيل من المبلغ والشهر وتاريخ الدفع وصورة الوصل. تراه العاملة المرتبطة به.",
            "المحادثة: نصوص الرسائل بين الكفيل والعاملة وترجمتها الآلية.",
            "مشاركة الشاشة: تُبثّ مباشرة فقط بعد موافقة العاملة على كل طلب، ولا تُسجَّل ولا تُحفظ.",
            "الإشعارات: رمز الجهاز اللازم لإرسال الإشعارات.",
            "سجلات تقنية: عنوان IP ونوع الجهاز وأوقات الطلبات، لحماية الخدمة وإصلاح الأعطال.",
          ],
        },
        {
          h: "كيف نستخدمها",
          p: [
            "نستخدم البيانات لتشغيل الخدمة فقط: ربط الكفيل بالعاملة، وعرض الموقع والرواتب والمحادثة، وإرسال الإشعارات ورموز التحقق، وإدارة الاشتراك. لا نبيع البيانات ولا نستخدمها للإعلانات.",
            "مدير المنصة يرى عدد المشتركين وحالة الاشتراكات والمدفوعات فقط، ولا يطّلع على مواقع العاملات أو المحادثات أو جلسات الشاشة. الاستثناء الوحيد: الرسالة التي يبلّغ عنها أحد الطرفين، فيرى المدير نصّها لمراجعة البلاغ.",
          ],
        },
        {
          h: "الجهات التي تعالج البيانات نيابة عنا",
          p: [
            "استضافة الخادم وقاعدة البيانات (Contabo، أوروبا)، وتخزين صور الوصولات (Cloudflare R2)، وإرسال رموز التحقق بالبريد (Resend)، والإشعارات (Expo وGoogle Firebase وApple)، والترجمة الآلية للمحادثة (Microsoft Azure Translator وGoogle Cloud Translation)، وقراءة رسالة بصوت مسموع عند الضغط على زر الاستماع (Google Gemini API)، وبيع الاشتراك وتجديده (Apple App Store وGoogle Play)، وصور الخريطة (OpenFreeMap). تُرسل لهذه الجهات البيانات اللازمة لعملها فقط، وتلتزم بحماية للبيانات مساوية لما في هذه السياسة على الأقل. لا نشارك البيانات مع أي جهة لأغراض الإعلان.",
          ],
        },
        {
          h: "مدة الاحتفاظ",
          p: [
            "الموقع: يُحذف تلقائياً بعد 30 يوماً، وفوراً عند حذف حساب العاملة أو حساب الكفيل.",
            "الرسائل المُبلّغ عنها: يُحفظ نصّها مع البلاغ سنة واحدة ثم يُحذف.",
            "المحادثة: تُحذف عند حذف حساب العاملة أو حساب الكفيل.",
            "الرواتب وصور الوصولات: تُحفظ سنتين من تاريخ تسجيلها، ثم تُحذف تلقائياً.",
            "سجل الموافقات على مشاركة الموقع وسحبها: يُحفظ كإثبات للموافقة.",
            "النسخ الاحتياطية: تُحذف بالتدريج خلال أيام من دورة النسخ الاحتياطي.",
          ],
        },
        {
          h: "حقوقك",
          p: [
            "يمكن للعاملة إيقاف مشاركة موقعها في أي وقت من إعدادات الهاتف، بإيقاف إذن الموقع لتطبيق العاملة. المواقع المُرسلة قبل ذلك تُحذف تلقائياً بعد 30 يوماً.",
            "يمكنك حذف حسابك من داخل التطبيق: الإعدادات ← حذف الحساب. أو راسلنا على العنوان أعلاه. التفاصيل في صفحة «حذف الحساب».",
            "يمكنك طلب نسخة من بياناتك أو تصحيحها بمراسلتنا.",
          ],
        },
        {
          h: "الأمان",
          p: [
            "الاتصال بين التطبيق والخادم مشفّر (HTTPS)، وكلمات المرور مشفّرة، وكل مستخدم يرى بيانات الحسابات المرتبطة به فقط.",
          ],
        },
        {
          h: "الأطفال",
          p: ["الخدمة موجهة للبالغين (18 سنة فأكثر) ولا نجمع بيانات أطفال عن قصد."],
        },
        {
          h: "التعديلات",
          p: [
            "قد نعدّل هذه السياسة، وننشر النسخة الجديدة في هذه الصفحة، ونخبر المستخدمين بأي تغيير جوهري داخل التطبيق.",
          ],
        },
      ],
    },
    en: {
      title: "Privacy policy",
      intro: `This policy explains what data the Kafeel apps (the sponsor app, which the platform's admins also sign in to, and the worker app) collect, why, and for how long. Data controller: ${operator}. Contact: ${email}.`,
      sections: [
        {
          h: "What we collect",
          p: [
            "Account: name, email, optional username and app language. Passwords are stored hashed and cannot be read by anyone. With Google or Apple sign-in we receive only your name and email.",
            "Subscription: the sponsor's subscription status and period. Buying, renewing and cancelling happen through the App Store or Google Play, which send us only what proves the subscription and its period. Card details never reach us.",
            "Location (worker app only): this phone belongs to the sponsor or the office; it is an internal work phone, not the worker's. After the worker's explicit consent, and because the phone belongs to the sponsor, the app collects the phone's location in the background, even when the app is closed or not in use, and sends it once every 4 hours; a permanent notification is shown on the phone while sharing is on. Only the linked sponsor sees the latest location and its time, and no one else sees it. The worker should not keep any personal data on this phone, and we take no responsibility for any personal data she keeps on it. The map in the sponsor app is drawn from OpenFreeMap map tiles; that service receives only the area being shown, never a name or account.",
            "Salaries: amount, month, payment date and receipt photo recorded by the sponsor, visible to the linked worker.",
            "Chat: messages between sponsor and worker and their machine translations.",
            "Screen sharing: streamed live only after the worker accepts each request; never recorded or stored.",
            "Notifications: the device token needed to send push notifications.",
            "Technical logs: IP address, device type and request times, to protect the service and fix problems.",
          ],
        },
        {
          h: "How we use it",
          p: [
            "Only to run the service: linking sponsor and worker, showing location, salaries and chat, sending notifications and verification codes, and managing subscriptions. We do not sell data or use it for advertising.",
            "The platform admin sees subscriber numbers, subscription status and payments only, never workers' locations, chats or screen sessions. The one exception: a message that either side reports, whose text the admin sees to review the report.",
          ],
        },
        {
          h: "Service providers",
          p: [
            "Server and database hosting (Contabo, Europe), receipt photo storage (Cloudflare R2), verification emails (Resend), push notifications (Expo, Google Firebase, Apple), chat machine translation (Microsoft Azure Translator, Google Cloud Translation), reading a message aloud when the listen button is tapped (Google Gemini API), selling and renewing the subscription (Apple App Store, Google Play) and map tiles (OpenFreeMap). Each receives only the data it needs and provides at least the same protection of the data as this policy. We share no data with anyone for advertising.",
          ],
        },
        {
          h: "How long we keep it",
          p: [
            "Location: deleted automatically after 30 days, and immediately when the worker's or the sponsor's account is deleted.",
            "Reported messages: the reported text is kept with the report for one year, then deleted.",
            "Chat: deleted when the worker's or the sponsor's account is deleted.",
            "Salary records and receipts: kept two years from when they were recorded, then deleted automatically.",
            "The log of location consents and withdrawals is kept as proof of consent.",
            "Backups roll off within days as the backup cycle rotates.",
          ],
        },
        {
          h: "Your rights",
          p: [
            "Workers can stop sharing their location at any time in the phone settings, by turning off the location permission for the worker app. Locations sent before that are deleted automatically after 30 days.",
            "You can delete your account in the app: Settings → Delete account, or by emailing us. See the “Delete account” page.",
            "You can ask us for a copy of your data or to correct it.",
          ],
        },
        {
          h: "Security",
          p: [
            "Traffic between the app and the server is encrypted (HTTPS), passwords are hashed, and each user only sees data of the accounts linked to them.",
          ],
        },
        {
          h: "Children",
          p: ["The service is for adults (18+). We do not knowingly collect children's data."],
        },
        {
          h: "Changes",
          p: [
            "We may update this policy. The new version is published on this page and material changes are announced in the app.",
          ],
        },
      ],
    },
  };
}

function terms({ operator, email }: Ctx): Record<Lang, Page> {
  return {
    ar: {
      title: "شروط الاستخدام",
      intro: `باستخدامك تطبيقات «كفيل» فإنك توافق على هذه الشروط. مقدّم الخدمة: ${operator}. للتواصل: ${email}.`,
      sections: [
        {
          h: "الخدمة",
          p: [
            "«كفيل» منصة تساعد الكفيل والعاملة المنزلية المرتبطة به على التواصل، وتسجيل الرواتب، ومشاركة الموقع والشاشة بموافقة العاملة. المنصة لا تحوّل الرواتب ولا تتدخل في علاقة العمل.",
          ],
        },
        {
          h: "الحساب",
          p: [
            "يجب أن تكون بالغاً وأن تقدّم بيانات صحيحة وأن تحافظ على سرية كلمة المرور. أنت مسؤول عن كل ما يتم من حسابك.",
          ],
        },
        {
          h: "الموافقة واحترام الخصوصية",
          p: [
            "لا تُشارك العاملة موقعها أو شاشتها إلا بموافقتها، ويحق لها رفض أي طلب، وإيقاف مشاركة الموقع في أي وقت من إعدادات الهاتف. يلتزم الكفيل باستخدام هذه الميزات بما يحترم خصوصية العاملة والقوانين المعمول بها، ويُمنع استخدامها للضغط أو الإيذاء.",
          ],
        },
        {
          h: "الاشتراك",
          p: [
            "ميزات الكفيل متاحة باشتراك شهري مدفوع عبر App Store أو Google Play، يتجدد تلقائياً حتى تلغيه من إعدادات حسابك في المتجر قبل نهاية الفترة بـ24 ساعة على الأقل. السعر معروض في التطبيق قبل الشراء، والاسترداد حسب سياسة المتجر. حذف الحساب لا يلغي الاشتراك. ينتهي الوصول إلى الميزات عند انتهاء الاشتراك.",
          ],
        },
        {
          h: "الاستخدام المقبول",
          p: [
            "يُمنع إساءة استخدام الخدمة، أو محاولة الوصول إلى بيانات غير مسموحة، أو إرسال محتوى مسيء أو مخالف للقانون. لا نتسامح مطلقاً مع المحتوى المسيء أو المستخدمين المسيئين.",
            "يمكن لكل طرف الإبلاغ عن أي رسالة من المحادثة (زر «إبلاغ» تحت الرسالة)، ونراجع البلاغات خلال 24 ساعة ونحذف المحتوى المخالف ونوقف حساب من أرسله. ولإيقاف التواصل مع الطرف الآخر نهائياً يمكن حذف الحساب في أي وقت.",
            "يحق لنا إيقاف أي حساب يخالف هذه الشروط.",
          ],
        },
        {
          h: "حدود المسؤولية",
          p: [
            "تُقدَّم الخدمة كما هي. الموقع المعروض تقريبي وقد يتأخر أو لا يتوفر حسب الجهاز والشبكة، والترجمة الآلية قد لا تكون دقيقة. لا نتحمل مسؤولية القرارات المبنية عليهما.",
          ],
        },
        {
          h: "إنهاء الحساب",
          p: ["يمكنك حذف حسابك في أي وقت من الإعدادات. تفاصيل ما يُحذف وما يُحفظ في سياسة الخصوصية."],
        },
        {
          h: "التعديلات",
          p: ["قد نعدّل هذه الشروط، ويُعدّ استمرارك في الاستخدام بعد نشرها موافقةً عليها."],
        },
      ],
    },
    en: {
      title: "Terms of use",
      intro: `By using the Kafeel apps you agree to these terms. Provider: ${operator}. Contact: ${email}.`,
      sections: [
        {
          h: "The service",
          p: [
            "Kafeel helps a sponsor and the domestic worker linked to them communicate, record salaries, and share location and screen with the worker's consent. Kafeel does not transfer salaries and is not a party to the employment relationship.",
          ],
        },
        {
          h: "Your account",
          p: [
            "You must be an adult, give accurate details and keep your password secret. You are responsible for everything done with your account.",
          ],
        },
        {
          h: "Consent and privacy",
          p: [
            "A worker shares location or screen only with her consent and may decline any request, or stop sharing her location at any time in the phone settings. Sponsors must use these features respectfully and lawfully, never to pressure or harm.",
          ],
        },
        {
          h: "Subscription",
          p: [
            "Sponsor features need a paid monthly subscription bought through the App Store or Google Play. It renews automatically until you cancel it in your store account settings at least 24 hours before the period ends. The price is shown in the app before buying, and refunds follow the store's policy. Deleting your account does not cancel the subscription. Access ends when the subscription ends.",
          ],
        },
        {
          h: "Acceptable use",
          p: [
            "Do not misuse the service, try to reach data you are not allowed to see, or send abusive or unlawful content. There is zero tolerance for objectionable content or abusive users.",
            "Either side can report any chat message (the “Report” button under it). We review reports within 24 hours, remove offending content and suspend the account that sent it. To stop all contact with the other side, either side can delete their account at any time.",
            "We may suspend accounts that break these terms.",
          ],
        },
        {
          h: "Liability",
          p: [
            "The service is provided as is. Shown locations are approximate and may be late or missing depending on the phone and network, and machine translation may be inaccurate. We are not liable for decisions based on them.",
          ],
        },
        {
          h: "Ending your account",
          p: [
            "You can delete your account at any time in Settings. What is deleted and kept is described in the privacy policy.",
          ],
        },
        {
          h: "Changes",
          p: [
            "We may change these terms; using the service after they are published means you accept them.",
          ],
        },
      ],
    },
  };
}

function deleteAccount({ email }: Ctx): Record<Lang, Page> {
  return {
    ar: {
      title: "حذف الحساب في كفيل",
      intro: "يمكنك حذف حسابك في تطبيق الكفيل أو تطبيق العاملة بنفسك في أي وقت.",
      sections: [
        {
          h: "من داخل التطبيق",
          p: [
            "1. افتح التطبيق وسجّل الدخول.",
            "2. ادخل إلى الإعدادات.",
            "3. اضغط «حذف الحساب» ثم أكّد.",
            "حذف الحساب لا يلغي اشتراك App Store أو Google Play: ألغِه أولاً من إعدادات حسابك في المتجر، وإلا يستمر التجديد.",
          ],
        },
        {
          h: "إذا لم تعد تستطيع الدخول",
          p: [
            `راسلنا من البريد المسجّل في الحساب على ${email} واكتب «حذف الحساب». نحذفه خلال 7 أيام ونرد عليك بالتأكيد.`,
          ],
        },
        {
          h: "ما يُحذف",
          p: [
            "الاسم والبريد الإلكتروني واسم المستخدم وطرق الدخول والجلسات ورموز الإشعارات فوراً. وينتهي ربط حساب الكفيل بحساب العاملة، فتُحذف مواقع العاملة والمحادثة وجلسات الشاشة.",
          ],
        },
        {
          h: "ما يُحفظ ولمدة كم",
          p: [
            "سجلات الرواتب وصور الوصولات تُحفظ سنتين من تاريخ تسجيلها ثم تُحذف تلقائياً. سجل الموافقات على مشاركة الموقع يُحفظ كإثبات. سجل مدفوعات الاشتراك يُحفظ لأغراض المحاسبة. النسخ الاحتياطية تُحذف بالتدريج خلال أيام.",
          ],
        },
      ],
    },
    en: {
      title: "Delete your Kafeel account",
      intro: "You can delete your sponsor or worker account yourself at any time.",
      sections: [
        {
          h: "In the app",
          p: [
            "1. Open the app and sign in.",
            "2. Go to Settings.",
            "3. Tap “Delete account” and confirm.",
            "Deleting the account does not cancel an App Store or Google Play subscription: cancel it first in your store account settings, or it keeps renewing.",
          ],
        },
        {
          h: "If you can no longer sign in",
          p: [
            `Email ${email} from the address on the account with the subject “Delete account”. We delete it within 7 days and confirm by email.`,
          ],
        },
        {
          h: "What is deleted",
          p: [
            "Name, email, username, sign-in methods, sessions and push tokens, immediately. The sponsor–worker link ends, which deletes the worker's locations, the chat and screen sessions.",
          ],
        },
        {
          h: "What is kept, and for how long",
          p: [
            "Salary records and receipt photos are kept two years from when they were recorded, then deleted automatically. The log of location consents is kept as proof. Subscription payment records are kept for accounting. Backups roll off within days.",
          ],
        },
      ],
    },
  };
}
