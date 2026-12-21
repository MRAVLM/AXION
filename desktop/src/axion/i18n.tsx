import { createContext, useContext, type ReactNode } from "react";

export type Lang = "en" | "fa";

export function resolveLang(language: "auto" | "en" | "fa", navigatorLanguage?: string): Lang {
  if (language === "fa" || language === "en") return language;
  return (navigatorLanguage ?? "en").toLowerCase().startsWith("fa") ? "fa" : "en";
}

type Entry = { en: string; fa: string };

const D: Record<string, Entry> = {
  // Shell
  "nav.agent": { en: "Agent", fa: "عامل" },
  "nav.projects": { en: "Projects", fa: "پروژه‌ها" },
  "nav.changes": { en: "Changes", fa: "تغییرات" },
  "nav.history": { en: "History", fa: "تاریخچه" },
  "nav.browser": { en: "Browser", fa: "مرورگر" },
  "nav.remote": { en: "Remote", fa: "ریموت" },
  "nav.doctor": { en: "Doctor", fa: "سلامت" },
  "nav.settings": { en: "Settings", fa: "تنظیمات" },
  "nav.about": { en: "About", fa: "درباره" },
  "group.workspace": { en: "Workspace", fa: "فضای کاری" },
  "group.system": { en: "System", fa: "سیستم" },
  "shell.commandCenter": { en: "Command Center", fa: "مرکز فرمان" },
  "shell.runtimeOn": { en: "Runtime connected", fa: "موتور متصل است" },
  "shell.runtimeOff": { en: "Runtime offline", fa: "موتور قطع است" },
  "shell.expand": { en: "Expand sidebar", fa: "باز کردن نوار کناری" },
  "shell.collapse": { en: "Collapse sidebar", fa: "بستن نوار کناری" },
  "shell.inspector": { en: "Inspector", fa: "بازرس" },
  "shell.demo": { en: "DEMO PREVIEW", fa: "نمایش آزمایشی" },
  "shell.demoNote": { en: "Demo preview — replies are not real", fa: "نمایش آزمایشی — پاسخ‌ها واقعی نیستند" },

  // Sessions
  "sessions.title": { en: "Sessions", fa: "نشست‌ها" },
  "sessions.new": { en: "New session", fa: "نشست جدید" },
  "sessions.empty": { en: "No sessions yet", fa: "هنوز نشستی نیست" },
  "sessions.rename": { en: "Rename", fa: "تغییر نام" },
  "sessions.delete": { en: "Delete", fa: "حذف" },
  "sessions.open": { en: "Open session", fa: "باز کردن نشست" },
  "sessions.untitled": { en: "Untitled session", fa: "نشست بی‌نام" },
  "sessions.history": { en: "All history", fa: "همه تاریخچه" },
  "sessions.runningBlocked": { en: "Stop the running turn before switching or creating a session.", fa: "برای تغییر یا ساخت نشست، ابتدا اجرای فعلی را متوقف کنید." },
  "sessions.renamed": { en: "Session renamed", fa: "نام نشست تغییر کرد" },
  "sessions.deleted": { en: "Session deleted", fa: "نشست حذف شد" },

  // Projects
  "projects.title": { en: "Projects", fa: "پروژه‌ها" },
  "projects.subtitle": { en: "Switch, open or remove workspaces.", fa: "پروژه‌ها را عوض کنید، باز کنید یا حذف کنید." },
  "projects.openFolder": { en: "Open folder", fa: "باز کردن پوشه" },
  "projects.manage": { en: "Manage projects", fa: "مدیریت پروژه‌ها" },
  "projects.switch": { en: "Switch project", fa: "تغییر پروژه" },
  "projects.noWorkspace": { en: "No project open", fa: "پروژه‌ای باز نیست" },
  "projects.openNow": { en: "Open now", fa: "باز" },
  "projects.recent": { en: "Recent projects", fa: "پروژه‌های اخیر" },
  "projects.search": { en: "Search projects…", fa: "جستجوی پروژه…" },
  "projects.refreshCurrent": { en: "Refresh", fa: "به‌روزرسانی" },
  "projects.open": { en: "Open", fa: "باز کردن" },
  "projects.reopen": { en: "Reopen", fa: "بازگشایی" },
  "projects.remove": { en: "Remove from list", fa: "حذف از فهرست" },
  "projects.emptyTitle": { en: "No recent projects", fa: "پروژه‌ای ثبت نشده" },
  "projects.emptyMessage": { en: "Open a folder to add it here.", fa: "یک پوشه را باز کنید تا اینجا اضافه شود." },
  "projects.manualPath": { en: "Enter a path instead", fa: "وارد کردن مسیر به‌صورت دستی" },
  "projects.pathPlaceholder": { en: "C:\\Projects\\my-app", fa: "C:\\Projects\\my-app" },
  "projects.pathHint": { en: "The runtime validates the folder before opening it.", fa: "موتور مسیر پوشه را قبل از باز کردن بررسی می‌کند." },
  "projects.footnote": { en: "Removing a project never deletes files on disk.", fa: "حذف پروژه از فهرست، فایل‌های روی دیسک را پاک نمی‌کند." },

  // Agent page
  "agent.heroTitle": { en: "What should we build?", fa: "چه چیزی بسازیم؟" },
  "agent.heroSub": { en: "Work in {name} · branch {branch}", fa: "کار در {name} · شاخه {branch}" },
  "agent.suggestion1": { en: "Explain this codebase and where to start", fa: "ساختار پروژه را توضیح بده و بگو از کجا شروع کنم" },
  "agent.suggestion2": { en: "Review current changes for bugs", fa: "تغییرات فعلی را برای باگ بررسی کن" },
  "agent.suggestion3": { en: "Find and fix the failing test", fa: "تست خراب را پیدا و درست کن" },
  "agent.openWsTitle": { en: "Choose a project to begin", fa: "برای شروع یک پروژه انتخاب کنید" },
  "agent.openWsDesc": { en: "AXION works inside a folder you choose.", fa: "AXION داخل پوشه‌ای که انتخاب می‌کنید کار می‌کند." },
  "agent.newSession": { en: "New session", fa: "نشست جدید" },
  "agent.changes": { en: "Changes", fa: "تغییرات" },
  "agent.stop": { en: "Stop", fa: "توقف" },
  "agent.send": { en: "Send", fa: "ارسال" },
  "agent.placeholder": { en: "Describe what to build, fix or explain…", fa: "بنویسید چه چیزی را بسازم، درست کنم یا توضیح دهم…" },
  "agent.placeholderRunning": { en: "AXION is working…", fa: "AXION در حال کار است…" },
  "agent.placeholderNoWs": { en: "Open a project first…", fa: "ابتدا یک پروژه باز کنید…" },
  "agent.pace": { en: "Pace", fa: "سرعت" },
  "agent.dryRun": { en: "Dry run", fa: "اجرای آزمایشی" },
  "agent.verbose": { en: "Verbose", fa: "جزئیات بیشتر" },
  "agent.dryOn": { en: "Dry run on", fa: "اجرای آزمایشی روشن" },
  "agent.dryOff": { en: "Dry run off", fa: "اجرای آزمایشی خاموش" },
  "agent.addFiles": { en: "Add files", fa: "افزودن فایل" },
  "agent.filesHint": { en: "File paths are mentioned in the request; the Core snapshot includes workspace context automatically.", fa: "مسیر فایل‌ها در درخواست ذکر می‌شود؛ Core خودش زمینه پروژه را ضمیمه می‌کند." },
  "agent.contextFiles": { en: "Context files", fa: "فایل‌های زمینه" },
  "agent.noFilesPicked": { en: "No files selected", fa: "فایلی انتخاب نشد" },
  "agent.you": { en: "You", fa: "شما" },
  "agent.copy": { en: "Copy", fa: "کپی" },
  "agent.copied": { en: "Copied", fa: "کپی شد" },
  "agent.editResend": { en: "Edit & resend", fa: "ویرایش و ارسال دوباره" },
  "agent.activity": { en: "Engine activity", fa: "فعالیت موتور" },
  "agent.thinking": { en: "Thinking", fa: "در حال فکر کردن" },
  "agent.starting": { en: "Starting", fa: "در حال شروع" },
  "agent.executing": { en: "Executing", fa: "در حال اجرا" },
  "agent.waitingApproval": { en: "Waiting approval", fa: "در انتظار تأیید" },
  "agent.completed": { en: "Completed", fa: "انجام شد" },
  "agent.failed": { en: "Error", fa: "خطا" },
  "agent.stopped": { en: "Stopped", fa: "متوقف شد" },
  "agent.idle": { en: "Idle", fa: "آماده" },
  "agent.turnDone": { en: "Done", fa: "انجام شد" },
  "agent.changedFiles": { en: "Files", fa: "فایل‌ها" },
  "agent.reviewChanges": { en: "Review changes", fa: "بررسی تغییرات" },
  "agent.turn": { en: "Turn", fa: "نوبت" },
  "agent.waitApprovalNote": { en: "Your decision is needed in the approval dialog.", fa: "تصمیم شما در پنجره تأیید لازم است." },
  "agent.workingNote": { en: "Working through your authenticated DeepSeek session…", fa: "در حال کار با نشست DeepSeek شما…" },
  "agent.connecting": { en: "Preparing KeylessAgent session…", fa: "در حال آماده‌سازی نشست KeylessAgent…" },
  "agent.close": { en: "Close", fa: "بستن" },

  // Settings
  "settings.title": { en: "Settings", fa: "تنظیمات" },
  "settings.subtitle": { en: "Appearance, language, agent and browser options.", fa: "ظاهر، زبان، گزینه‌های عامل و مرورگر." },
  "settings.general": { en: "General", fa: "عمومی" },
  "settings.appearance": { en: "Appearance", fa: "ظاهر" },
  "settings.agent": { en: "Agent", fa: "عامل" },
  "settings.browser": { en: "Browser", fa: "مرورگر" },
  "settings.workspace": { en: "Workspace", fa: "فضای کاری" },
  "settings.advanced": { en: "Advanced", fa: "پیشرفته" },
  "settings.language": { en: "Language", fa: "زبان" },
  "settings.languageDesc": { en: "Interface language and text direction.", fa: "زبان رابط کاربری و جهت متن." },
  "settings.langAuto": { en: "Auto", fa: "خودکار" },
  "settings.langEn": { en: "English", fa: "English" },
  "settings.langFa": { en: "فارسی", fa: "فارسی" },
  "settings.themeMode": { en: "Accent mode", fa: "حالت رنگ تأکیدی" },
  "settings.themeModeDesc": { en: "Ambient changes with agent state. Fixed keeps one accent.", fa: "حالت پویا با وضعیت عامل عوض می‌شود. حالت ثابت یک رنگ را نگه می‌دارد." },
  "settings.ambient": { en: "Ambient", fa: "پویا" },
  "settings.fixed": { en: "Fixed accent", fa: "رنگ ثابت" },
  "settings.accent": { en: "Accent color", fa: "رنگ تأکیدی" },
  "settings.background": { en: "Background theme", fa: "تم پس‌زمینه" },
  "settings.backgroundDesc": { en: "Pick a background or choose a custom color. The glass layers blend with it.", fa: "یک پس‌زمینه انتخاب کنید یا رنگ دلخواه بگذارید. لایه‌های شیشه‌ای با آن هماهنگ می‌شوند." },
  "settings.customColor": { en: "Custom color", fa: "رنگ دلخواه" },
  "settings.glass": { en: "Glass surfaces", fa: "سطوح شیشه‌ای" },
  "settings.glassDesc": { en: "Translucent glass panels with blur.", fa: "پنل‌های شیشه‌ای نیمه‌شفاف با محو شدن پس‌زمینه." },
  "settings.reduceMotion": { en: "Reduce motion", fa: "کاهش انیمیشن" },
  "settings.reduceMotionDesc": { en: "Disable non-essential animation.", fa: "انیمیشن‌های غیرضروری را خاموش کن." },
  "settings.performance": { en: "Performance mode", fa: "حالت کم‌مصرف" },
  "settings.performanceDesc": { en: "Reduce blur and effects on slower machines.", fa: "محو شدن و افکت‌ها را برای سیستم‌های ضعیف‌تر کم کن." },
  "settings.fontSize": { en: "Font size", fa: "اندازه فونت" },
  "settings.density": { en: "Density", fa: "تراکم" },
  "settings.densityBalanced": { en: "Balanced", fa: "متعادل" },
  "settings.densityCompact": { en: "Compact", fa: "فشرده" },
  "settings.startup": { en: "Startup", fa: "شروع برنامه" },
  "settings.startupLast": { en: "Last project", fa: "آخرین پروژه" },
  "settings.startupProjects": { en: "Projects", fa: "پروژه‌ها" },
  "settings.pace": { en: "Default pace", fa: "سرعت پیش‌فرض" },
  "settings.paceStep": { en: "Step", fa: "گام‌به‌گام" },
  "settings.paceBalanced": { en: "Balanced", fa: "متعادل" },
  "settings.paceBatch": { en: "Batch", fa: "دسته‌ای" },
  "settings.dryRunDefault": { en: "Dry run by default", fa: "اجرای آزمایشی به‌صورت پیش‌فرض" },
  "settings.verbose": { en: "Verbose diagnostics", fa: "جزئیات تشخیصی" },
  "settings.approvalMode": { en: "Approval mode", fa: "حالت تأیید" },
  "settings.approvalModeDesc": { en: "Saved to the workspace by KeylessAgent Core.", fa: "توسط KeylessAgent Core در پروژه ذخیره می‌شود." },
  "settings.approvalAsk": { en: "Ask — confirm risky operations", fa: "پرسش — تأیید کارهای پرخطر" },
  "settings.approvalAutoSafe": { en: "AutoSafe — auto-approve safe only", fa: "ایمن خودکار — فقط کارهای ایمن" },
  "settings.approvalAuto": { en: "Auto — approve all prompts", fa: "خودکار — تأیید همه درخواست‌ها" },
  "settings.apply": { en: "Apply", fa: "اعمال" },
  "settings.saving": { en: "Saving…", fa: "در حال ذخیره…" },
  "settings.saved": { en: "Saved", fa: "ذخیره شد" },
  "settings.chromePath": { en: "Chrome path", fa: "مسیر Chrome" },
  "settings.chromePlaceholder": { en: "Auto-detect Chrome", fa: "تشخیص خودکار Chrome" },
  "settings.autoLaunch": { en: "Auto-launch Chrome", fa: "اجرای خودکار Chrome" },
  "settings.reuseTab": { en: "Reuse chat tab", fa: "استفاده دوباره از تب چت" },
  "settings.browserNote": { en: "KeylessAgent uses its own Chrome profile. AXION never reads cookies or passwords.", fa: "KeylessAgent از پروفایل Chrome خودش استفاده می‌کند. AXION هرگز کوکی یا رمز نمی‌خواند." },
  "settings.openBrowser": { en: "Open Browser page", fa: "باز کردن صفحه مرورگر" },
  "settings.defaultWorkspace": { en: "Default workspace", fa: "پروژه پیش‌فرض" },
  "settings.useCurrent": { en: "Use current project", fa: "استفاده از پروژه فعلی" },
  "settings.clear": { en: "Clear", fa: "پاک کردن" },
  "settings.noDefaultWs": { en: "No default workspace", fa: "پروژه پیش‌فرضی تعیین نشده" },
  "settings.backups": { en: "Backups", fa: "پشتیبان‌ها" },
  "settings.restoreBackup": { en: "Restore latest backup…", fa: "بازگردانی آخرین پشتیبان…" },
  "settings.security": { en: "Security stays with KeylessAgent Core: approvals, protected branches, path sandbox and backups.", fa: "امنیت با KeylessAgent Core است: تأییدها، شاخه‌های محافظت‌شده، محدوده مسیر و پشتیبان‌ها." },
  "settings.runtime": { en: "Runtime", fa: "موتور اجرا" },
  "settings.connected": { en: "Connected", fa: "متصل" },
  "settings.offline": { en: "Offline", fa: "قطع" },
  "settings.restartHost": { en: "Restart host", fa: "راه‌اندازی دوباره موتور" },
  "settings.openDoctor": { en: "Open Doctor", fa: "باز کردن سلامت" },
  "settings.reset": { en: "Reset preferences…", fa: "بازنشانی تنظیمات…" },
  "settings.openAbout": { en: "About AXION", fa: "درباره AXION" },
  "settings.updates": { en: "Updates", fa: "به‌روزرسانی‌ها" },
  "settings.updatesNote": { en: "Installers are built by GitHub Actions and published on GitHub Releases.", fa: "نصب‌کننده‌ها توسط GitHub Actions ساخته و در GitHub Releases منتشر می‌شوند." },

  // About
  "about.subtitle": { en: "Engineered for Intelligence", fa: "ساخته‌شده برای هوشمندی" },
  "about.desc": { en: "A focused desktop coding environment powered by the real KeylessAgent Core.", fa: "یک محیط برنامه‌نویسی دسکتاپ متمرکز که با هسته واقعی KeylessAgent کار می‌کند." },
  "about.connectTitle": { en: "Connect to DeepSeek", fa: "اتصال به DeepSeek" },
  "about.step1Title": { en: "Install and open AXION", fa: "AXION را نصب و باز کنید" },
  "about.step1Desc": { en: "Download the installer from GitHub Releases and open a project folder.", fa: "نصب‌کننده را از GitHub Releases بگیرید و یک پروژه باز کنید." },
  "about.step2Title": { en: "Open the KeylessAgent browser", fa: "مرورگر KeylessAgent را باز کنید" },
  "about.step2Desc": { en: "Go to Browser and press Open Chrome. AXION starts Chrome with its own profile.", fa: "به صفحه مرورگر بروید و Open Chrome را بزنید. Chrome با پروفایل مخصوص KeylessAgent باز می‌شود." },
  "about.step3Title": { en: "Sign in once", fa: "یک بار وارد شوید" },
  "about.step3Desc": { en: "Log in to chat.deepseek.com in that Chrome window. The login stays in that profile. No API key is needed.", fa: "در همان پنجره Chrome وارد chat.deepseek.com شوید. ورود در آن پروفایل می‌ماند. به کلید API نیازی نیست." },
  "about.step4Title": { en: "Send a request", fa: "درخواست بفرستید" },
  "about.step4Desc": { en: "Return to Agent and send your request. Every turn runs through KeylessAgent Core and asks before risky work.", fa: "به بخش عامل برگردید و درخواست را بفرستید. هر نوبت از KeylessAgent Core رد می‌شود و قبل از کار پرخطر اجازه می‌گیرد." },
  "about.updatesTitle": { en: "Updates and downloads", fa: "به‌روزرسانی و دانلود" },
  "about.updatesDesc": { en: "GitHub Actions tests and builds AXION for Windows, macOS and Linux, and each tagged release publishes all installers together on GitHub Releases. AXION 1.0.0 has no silent auto-updater yet: download the new installer for your platform and install it to update.", fa: "GitHub Actions نسخه‌های ویندوز، مک و لینوکس AXION را آزمایش و آماده می‌کند و هر انتشار برچسب‌دار همه نصب‌کننده‌ها را کنار هم در GitHub Releases منتشر می‌کند. نسخه 1.0.0 هنوز به‌روزرسانی خودکار بی‌صدا ندارد: نصب‌کننده جدید پلتفرم خود را دانلود و نصب کنید." },
  "about.releases": { en: "GitHub Releases", fa: "انتشارهای GitHub" },
  "about.repo": { en: "GitHub repository", fa: "مخزن GitHub" },
  "about.demo": { en: "Online demo", fa: "دموی آنلاین" },
  "about.docs": { en: "Documentation", fa: "مستندات" },
  "about.runtime": { en: "Runtime", fa: "موتور اجرا" },
  "about.licenses": { en: "Licenses and notices", fa: "مجوزها و اعلان‌ها" },
  "about.demoNote": { en: "The online demo is a UI preview only. Real turns run in the desktop app.", fa: "دموی آنلاین فقط پیش‌نمایش رابط است. اجرای واقعی داخل برنامه دسکتاپ انجام می‌شود." },
  "about.makeInstaller": { en: "Installers are built automatically on GitHub Actions for Windows (NSIS/MSI), macOS (DMG/app zip) and Linux (AppImage/deb).", fa: "نصب‌کننده‌ها به‌صورت خودکار در GitHub Actions برای ویندوز (NSIS/MSI)، مک (DMG و zip برنامه) و لینوکس (AppImage/deb) ساخته می‌شوند." },
  "about.copyright": { en: "© 2026 Amir Ali Marjani (MRAVLM) · امیرعلی مرجانی · Apache-2.0", fa: "© ۲۰۲۶ امیرعلی مرجانی (MRAVLM) · Amir Ali Marjani · Apache-2.0" },

  // Common
  "common.close": { en: "Close", fa: "بستن" },
  "common.cancel": { en: "Cancel", fa: "لغو" },
  "common.delete": { en: "Delete", fa: "حذف" },
  "common.save": { en: "Save", fa: "ذخیره" },
  "common.reload": { en: "Reload", fa: "بارگذاری دوباره" },
};

export function translate(lang: Lang, key: string, vars?: Record<string, string>): string {
  const entry = D[key];
  let text = entry ? entry[lang] : key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(value);
  }
  return text;
}

const I18nContext = createContext<{ lang: Lang; t: (key: string, vars?: Record<string, string>) => string; dir: "rtl" | "ltr" }>({
  lang: "en",
  t: (key, vars) => translate("en", key, vars),
  dir: "ltr",
});

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const value = {
    lang,
    dir: (lang === "fa" ? "rtl" : "ltr") as "rtl" | "ltr",
    t: (key: string, vars?: Record<string, string>) => translate(lang, key, vars),
  };
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
