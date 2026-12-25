# PharmaBill Pro — Android APK Build Folder

এই ফোল্ডারে (`android-apk/`) **PharmaBill Pro** অ্যাপটির Android APK বানানোর জন্য সম্পূর্ণ Capacitor প্রজেক্ট এবং অটোমেটিক বিল্ড স্ক্রিপ্ট দেওয়া হয়েছে।

> **নোট:** এই ক্লাউড এনভায়রনমেন্টে Java (JDK) এবং Android SDK ইনস্টল না থাকায় সরাসরি ফাইনাল বাইনারি `.apk` ফাইল এখানে কম্পাইল করা যায় না। নিচের যেকোনো একটি সহজ উপায়ে **real, installable `.apk`** বানিয়ে নিতে পারবেন।

---

## পদ্ধতি ১: Android Studio ছাড়াই GitHub Actions দিয়ে APK ডাউনলোড (সবচেয়ে সহজ)

1. এই প্রজেক্টটি আপনার **GitHub** রিপোজিটরিতে Push করুন।
2. GitHub-এ **Actions** ট্যাবে যান।
3. বাম পাশে **Build Android APK** সিলেক্ট করে **Run workflow** চাপুন (অথবা `main` শাখায় push করলেই অটোমেটিক চালু হবে)।
4. বিল্ড শেষ হলে নিচের **Artifacts** সেকশন থেকে **`PharmaBill-Pro-APK`** ডাউনলোড করুন — এর ভেতরে `PharmaBill-Pro.apk` পেয়ে যাবেন।

*(GitHub Actions ফাইলটি ইতিমধ্যেই তৈরি করা আছে: `.github/workflows/build-apk.yml`)*

---

## পদ্ধতি ২: নিজের কম্পিউটারে এক কমান্ডে APK তৈরি

### প্রয়োজনীয় সফটওয়্যার:
- Node.js 20+
- Java JDK 21
- Android Studio / Android SDK (`ANDROID_HOME` সেট করা থাকতে হবে)

### Windows-এ:
`android-apk/build-apk.bat` ফাইলটিতে ডাবল-ক্লিক করুন অথবা কমান্ড প্রম্পটে চালান:
```bat
android-apk\build-apk.bat
```

### Linux / macOS-এ:
```bash
chmod +x android-apk/build-apk.sh
./android-apk/build-apk.sh
```

বিল্ড শেষ হলে আপনার APK ফাইলটি এখানে সেভ হবে:
```
android-apk/output/PharmaBill-Pro.apk
```

---

## পদ্ধতি ৩: Android Studio দিয়ে ওপেন করে Build

```bash
npm install
npm run build
cd android-apk
npm install
npx cap sync android
npx cap open android
```

Android Studio খুলে গেলে:
- **Build → Build Bundle(s) / APK(s) → Build APK(s)** ক্লিক করুন।

---

## গুরুত্বপূর্ণ তথ্য (Firebase & Login)
- এই অ্যাপটি `https://localhost` স্কিমে Capacitor WebView-এর ভেতরে চলে, তাই **Firebase Auth & Cloud Firestore** স্বাভাবিক নিয়মেই কাজ করে (`localhost` Firebase-এ ডিফল্টভাবে অনুমোদিত)।
- **Email/Password** লগইন সরাসরি কাজ করবে। Google Sign-In popup Android WebView-এর ভেতরে কিছু ফোনে ব্লক হতে পারে; প্রয়োজনে Email/Password ব্যবহার করুন অথবা নেটিভ Google Auth প্লাগইন (`@codetrix-studio/capacitor-google-auth`) যোগ করতে পারেন।
- এই APK ফাইলটি Debug-signed; আপনার ফোনে ইনস্টল করার সময় **"Install unknown apps"** অনুমতি দিতে হবে। Play Store-এ আপলোড করার জন্য Android Studio থেকে Release Keystore দিয়ে সাইন করে `.aab` / `.apk` জেনারেট করুন।
