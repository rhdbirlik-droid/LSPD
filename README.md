# Los Santos Police Department

FiveM rol yapma topluluğu için İngilizce varsayılanlı, Türkçe destekli LSPD sitesi. Phase 01 ana sayfası korunmuştur. Phase 02, site içinde çok adımlı çevrim içi başvuru ve sınırlı bilgi gösteren başvuru durumu sorgusu ekler.

Başvurular **Supabase kurulumu tamamlanmadan gönderilemez**. Bu durumda form açık bir yapılandırma uyarısı gösterir; sahte başvuru veya örnek veri oluşturmaz. Başvuru taslağı yalnızca açık tarayıcı sekmesinin `sessionStorage` alanında tutulur ve başarılı gönderimden sonra silinir.

## Sayfalar ve kaynaklar

- `index.html` — Phase 01 ana sayfası.
- `recruitment/index.html` — alım bilgileri, SSS ve beş adımlı çevrim içi form.
- `application-status/index.html` — takip koduyla güvenli durum sorgusu.
- `js/recruitment.js`, `js/application-status.js` — form, taslak, doğrulama ve durum arayüzü.
- `js/settings.js` — Supabase proje URL'si ve herkese açık anon/publishable anahtar.
- `js/translations.js` — ana sayfa, alım formu, durum sayfası ve personel portalı İngilizce/Türkçe metinleri.
- `supabase/schema.sql` — tablolar, kısıtlar, RLS, rol yetkileri, audit kayıtları ve hız limiti.
- `supabase/migrations/202612260001_personnel_portal.sql` — personel şeması, rol izinleri, RLS ve özel belge deposu.
- `supabase/functions/submit-application/` — doğrulama, hız limiti ve sunucuda üretilen takip koduyla başvuru kaydı.
- `supabase/functions/check-application-status/` — yalnızca izin verilen başvuru durum alanlarını döndüren uç.
- `personnel/` ve `js/personnel.js` — GitHub Pages uyumlu personel sayfaları, giriş ve portal arayüzü.
- `supabase/functions/manage-personnel/` — Auth kullanıcı daveti, yetkili profil yönetimi ve parola kurtarma.

Başvuru yönetimi bu sürümde mevcut bir Supabase yetkilendirmesiyle korunur; yönetici parolası web sitesinde tutulmaz. Phase 03 ayrıca aşağıda açıklanan ayrı bir personel portalı ve personel hesap yönetimi ekler.

## Supabase kurulumu

1. Supabase'te bir proje oluşturun. Project URL ve **anon/publishable** anahtarını alın.
2. Supabase Dashboard → **SQL Editor** bölümünde `supabase/schema.sql` dosyasının tamamını çalıştırın. Uygulama tablolarına herkese açık okuma/yazma izni verilmez; RLS açıktır.
3. `js/settings.js` içindeki `supabaseUrl` ve `supabaseAnonKey` alanlarını doldurun. Tarayıcıya yalnızca anon/publishable anahtar konabilir. **Service-role/secret anahtarını HTML, JavaScript, GitHub veya bu ayar dosyasına koymayın.**
4. Supabase CLI ile projeyi bağlayın ve sunucu tarafı hız limiti için gizli pepper ayarlayın:

   ```sh
   supabase login
   supabase link --project-ref PROJE_KIMLIGI
   supabase secrets set RATE_LIMIT_PEPPER="$(openssl rand -base64 48)"
   ```

   `SUPABASE_URL` ve `SUPABASE_SERVICE_ROLE_KEY` değerleri yalnızca Edge Function çalışma ortamında bulunmalıdır. Platform bunları otomatik sağlamıyorsa Supabase Function secrets bölümünden ekleyin; kaynak koda yazmayın. `RATE_LIMIT_PEPPER` için en az 32 karakterlik özel ve rastgele bir değer kullanın.

5. `supabase/config.toml` ayarlarıyla iki public Edge Function'ı yayımlayın:

   ```sh
   supabase functions deploy submit-application
   supabase functions deploy check-application-status
   ```

   Fonksiyon uçları kimlik doğrulaması olmadan çağrılabilir; ancak uygulama veritabanına yalnızca sunucu tarafındaki service-role anahtarıyla erişir. Başvuru ve durum sorguları IP adresinin pepper ile HMAC özeti üzerinden veritabanında hız sınırlamasına tabidir. Ham IP saklanmaz.

6. Başvuru kayıtlarını Supabase SQL Editor veya yetkili yönetici arayüzü üzerinden inceleyin. Yönetici yetkisi, Supabase Auth'ta oluşturulan kullanıcıya güvenilir SQL işlemiyle atanır. Örnek:

   ```sql
   insert into public.admin_authorizations (user_id, role)
   values ('AUTH_USER_UUID', 'reviewer');
   ```

   Rolleri: `reviewer` (başvuruları okuma), `admin` ve `super_admin` (başvuru durumu/genel mesaj güncelleme ve dahili not ekleme). Herkese açık kayıt açmayın. Kullanıcı oluşturma/yetki verme yalnızca güvenilir operatör tarafından yapılmalıdır.

## GitHub Pages

1. Değişiklikleri GitHub deposuna gönderin.
2. **Settings → Pages → Deploy from a branch** seçin; yayın dalını ve repository root dizinini belirleyin.
3. Ana sayfa, `/recruitment/` ve `/application-status/` bağlantılarını yayınlanan GitHub Pages adresinde doğrulayın.

Site GitHub Pages'te statik çalışır; VDS veya kendi sunucunuz gerekmez. Yerelde şu komutla açabilirsiniz:

```sh
python3 -m http.server 8000
```

Ardından `http://localhost:8000/` adresine gidin.

## Güvenlik ve yayın öncesi kontrol

- Supabase yapılandırması veya Edge Function kurulumu eksikse site başarı mesajı göstermez.
- Başvuru formu alanları hem tarayıcıda hem Edge Function içinde doğrulanır. Takip kodu `crypto.getRandomValues()` ile sunucuda üretilir ve veritabanında benzersiz kısıtla korunur. Idempotency token tekrar gönderimlerde yinelenen kayıtları önler.
- Anon kullanıcıların başvuru tablolarını doğrudan okuma/yazma yetkisi yoktur. Durum Edge Function'ı yalnızca takip kodu, gönderim tarihi, durum ve genel mesaj sütunlarını sorgular; yanıtları veya dahili notları döndürmez.
- Örnek LSPD mührü `logo.png` dosyasıdır. `Lossantos_seal.webp` bu projede bulunmadığından mevcut kullanıcı amblemi değiştirilmemiştir.
- Başvuruya başlamadan önce `js/translations.js` içeriğini, alım koşullarını ve topluluğun gerçek kurallarını gözden geçirin.

## Phase 03 — Personnel Portal

The portal adds static GitHub Pages routes at `/personnel/login/`, `/personnel/dashboard/`, `/personnel/profile/`, `/personnel/announcements/`, `/personnel/training/`, `/personnel/attendance/`, `/personnel/reports/`, `/personnel/career/`, `/personnel/awards/`, `/personnel/documents/`, `/personnel/notifications/`, and `/personnel/admin/`. English and Turkish are supported through the existing language preference. All portal records are fetched from Supabase; an empty table is shown as empty, not filled with sample personnel data.

**It is not operational until the Supabase setup below is completed and verified.** No personnel account can register publicly. An authorized administrator invites each employee; the employee sets a password from the invitation link. The site never receives or stores a temporary or existing password. The browser receives only the Supabase public/anon key. The service-role key remains in the Edge Function environment.

### Supabase setup

1. Use the existing project and run `supabase/schema.sql` first if the Phase 02 application schema has not already been installed. Then run the complete `supabase/migrations/202612260001_personnel_portal.sql` migration in the Supabase SQL Editor (or apply it through your established migration workflow). It creates the personnel tables, role permissions, private document bucket, indexes, constraints, and RLS policies. Do not make personnel tables publicly readable.
2. In **Authentication → URL Configuration**, set the Site URL to the GitHub Pages site base and add the exact redirect URL `<GITHUB_PAGES_BASE>/personnel/login/` to the allowed redirect URLs. For a project site, the base includes the repository path, for example `https://OWNER.github.io/REPOSITORY`. Enable email/password authentication and configure a real SMTP provider for invitations and password recovery; Supabase's default email service may be restricted.
3. Set the website's public configuration in `js/settings.js`:

   ```js
   supabaseUrl: "https://PROJECT_REF.supabase.co",
   supabaseAnonKey: "YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY"
   ```

   These are the only Supabase credentials that belong in the static site. Never place a service-role/secret key in the repository.
4. Install/link the Supabase CLI project and configure the Edge Function's site redirect base:

   ```sh
   supabase login
   supabase link --project-ref PROJECT_REF
   supabase secrets set PERSONNEL_PORTAL_URL="https://OWNER.github.io/REPOSITORY"
   supabase functions deploy manage-personnel
   ```

   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to deployed functions. If they are not available in your project, configure them as function secrets in Supabase; do not add them to code or GitHub. `PERSONNEL_PORTAL_URL` must be the HTTPS site base, without a trailing slash.
5. Initialize the first administrator **once, using a trusted operator**:
   - Create/invite the first Auth user in Supabase Dashboard → Authentication → Users. Verify the email and have the operator set a strong password. Do not enable public sign-up.
   - Copy the new Auth user UUID. In SQL Editor, replace every example value below with that administrator's real fictional-character, Discord, email, and unique badge details, then execute as a transaction:

     ```sql
     begin;
     insert into public.admin_authorizations (user_id, role)
     values ('AUTH_USER_UUID'::uuid, 'super_admin');

     insert into public.personnel_profiles
       (user_id, character_name, discord_username, discord_user_id,
        badge_number, rank, role, division_id, email, active)
     select 'AUTH_USER_UUID'::uuid, 'CHARACTER FULL NAME', 'DISCORD NAME',
            '17_TO_20_DIGIT_DISCORD_ID', 'UNIQUE_BADGE', 'Chief of Police',
            'administrator', id, 'ADMIN_EMAIL@example.com', true
     from public.personnel_divisions
     where name = 'Patrol Division';
     commit;
     ```

     The profile insert must return one row; if the selected division or any required value is wrong, roll back and correct it before committing. Protect the Supabase project-owner credentials and restrict SQL Editor access. The bootstrap SQL is a one-time trusted setup step, not a public account-creation path.
6. Sign in at `<GITHUB_PAGES_BASE>/personnel/login/`. Administrators create accounts under **Personnel Management**. The invited employee follows the email link, sets a password, and then signs in. A password recovery email can be sent by an administrator from the personnel record.

The Edge Function verifies the caller's Supabase session and `admin_authorizations` server-side, validates profile fields, rate-limits account creation/recovery, provisions Auth users, and writes audit records. Supabase Auth's configured rate limits protect password sign-in and public recovery requests; review those limits in the project before launch. Database RLS remains the access boundary for profile and module reads/updates; a URL or hidden button does not grant access. Administrator privileges require the protected `admin_authorizations` record and are not derived from a user-editable profile role. Supervisors can only manage permitted subordinate records within their authorized scope. Deactivation bans the Auth user and causes personnel RLS checks to deny the inactive account. The login's remember-device option stores Auth tokens in browser local storage; without it tokens remain in tab-scoped session storage. Passwords are never stored in browser storage.

### Phase 03 verification status

This repository cannot verify a live sign-in, invitation delivery, password setup, or RLS policy against your Supabase project without its configured project and test accounts. After setup, test administrator and officer sign-in, invite acceptance and password setup, recovery, deactivation (including an already-open session), supervisor/administrator permissions, cross-officer reads, private document links, and both languages on desktop/mobile before declaring the portal operational. Never use the service-role key in browser tests.
