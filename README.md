# Outline Browser Proxy · پراکسی Outline برای کروم

Route Chrome web traffic through your Outline server and choose which domains or IP ranges connect directly. The extension supports English and Persian. Bring your own Outline key.

## Install on Linux x86-64

1. Download and extract the [Linux package](https://github.com/meysamzandy/outline-browser-proxy/releases/latest/download/outline-browser-proxy-linux-x86_64.tar.gz). Python 3 is required for the installer.
2. Open a terminal in the extracted folder and register the companion app.

```sh
sh ./install.sh
```

3. Open Chrome's extensions page, enable **Developer mode**, select **Load unpacked**, then choose the `extension` folder inside the extracted folder.

```text
chrome://extensions
```

4. Open **Outline Browser Proxy**, enter your Outline key, and select **Connect**. Under **Direct routes**, use one domain, subdomain pattern, IP or CIDR range per line. `example.com` and `*.example.com` match the root domain and its subdomains respectively.

The Linux download includes a prebuilt companion. For a source checkout, `./install.sh` builds it with Go 1.26 or newer if the binary is absent. The installer uses your Linux user account without administrator privileges.

[Privacy policy](https://meysamzandy.github.io/outline-browser-proxy/privacy.html) · [English preview](docs/screenshots/en.png) · [Persian preview](docs/screenshots/fa.png)

## فارسی

این اکستنشن درخواست‌های وب را در پروفایل Google Chrome از طریق پراکسی محلی Outline می‌فرستد. برنامهٔ محلی روی لینوکس اجرا می‌شود و تنظیم شبکهٔ سیستم و برنامه‌های دیگر را تغییر نمی‌دهد. زبان فارسی یا انگلیسی را از بالای پنجره انتخاب کنید.

[نصب و پشتیبانی](https://meysamzandy.github.io/outline-browser-proxy/) · [حریم خصوصی](https://meysamzandy.github.io/outline-browser-proxy/privacy.html) · [Meysam Zandy](https://www.linkedin.com/in/meysamznd/)

## نصب روی لینوکس x86-64

۱. [بستهٔ لینوکس](https://github.com/meysamzandy/outline-browser-proxy/releases/latest/download/outline-browser-proxy-linux-x86_64.tar.gz) را دانلود و استخراج کنید. ترمینال را در پوشهٔ استخراج‌شده باز کنید و برای ثبت برنامهٔ همراه این دستور را اجرا کنید. نصب‌کننده به Python 3 نیاز دارد.

```sh
sh ./install.sh
```

۲. صفحهٔ زیر را در Google Chrome باز کنید و «Developer mode» را روشن کنید.

```text
chrome://extensions
```

۳. روی «Load unpacked» بزنید و پوشهٔ `extension` داخل بستهٔ استخراج‌شده را انتخاب کنید. اسکریپت نصب مسیر کامل آن را چاپ می‌کند.

۴. اکستنشن «پراکسی Outline برای کروم» را از منوی Extensions باز کنید، کلید را وارد کنید و روی «اتصال» بزنید. اتصال را با باز کردن یک سایت بررسی کنید. اکستنشن آخرین کلید را در حافظهٔ محلی Chrome نگه می‌دارد و هنگام شروع بعدی Chrome دوباره تلاش می‌کند. «قطع اتصال» پراکسی این اکستنشن را برمی‌دارد.

## کلیدهای دسترسی

- کلید ثابت `ss://` شامل قالب مرسوم Outline، قالب قدیمی Base64 و گزینهٔ `prefix`.
- کلید پویا `ssconf://` یا نشانی `https://` با پاسخ حاوی لینک `ss://`، JSON معمول Outline، یا YAML با `transport: tcpudp` و بخش TCP از نوع Shadowsocks. در YAML، endpoint ساده، WebSocket و `first-supported` برای این endpointها پشتیبانی می‌شوند.
- اگر برنامهٔ محلی فعال باشد، رابط وضعیت «پراکسی فعال» را نشان می‌دهد. اعتبار کلید و دسترسی به مقصد هنگام درخواست واقعی مشخص می‌شود.

## مسیرهای مستقیم

در کادر «مسیرهای مستقیم»، هر قانون را در یک خط بنویسید و ذخیره کنید.

```text
example.ir
*.example.ir
203.0.113.42
192.168.10.0/24
2001:db8::/32
```

`example.ir` فقط دامنهٔ اصلی و `*.example.ir` فقط زیردامنه‌ها را مستقیم باز می‌کند. قانون IP و CIDR وقتی اعمال می‌شود که خود IP در نشانی باشد. برای سایتی که با نام دامنه باز می‌کنید، قانون دامنه بنویسید. بای‌پس برای کل میزبان است. برای مسیرهای یک سایت مثل `/account` باید کل دامنه را انتخاب کنید. Chrome به‌طور پیش‌فرض نشانی‌های محلی مثل `localhost` را مستقیم باز می‌کند.

پراکسی SOCKS5 در Chrome درخواست‌های TCP وب را پوشش می‌دهد. اکستنشن هنگام اتصال، UDP مستقیم WebRTC را محدود می‌کند. بعضی تماس‌های صوتی و تصویری ممکن است به‌خاطر این محدودیت به اتصال رله نیاز داشته باشند. اگر برنامهٔ محلی از دسترس خارج شود، Chrome برای سایت‌های بیرون از بای‌پس خطای پراکسی می‌دهد. برای بازگشت به تنظیم قبلی Chrome روی «قطع اتصال» بزنید.

[مستندات پراکسی Chrome](https://chromium.googlesource.com/chromium/src/+/HEAD/net/docs/proxy.md) · [کلیدهای پویای Outline](https://developer.getoutline.org/vpn/management/dynamic-access-keys/)

## بررسی از سورس

```sh
node --test tests/*.test.mjs
(cd native && go test ./...)
```
