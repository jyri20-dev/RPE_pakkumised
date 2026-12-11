# RPE Töökaart Androidile

Androidi rakendus avab RPE Halduse töökaardi. Autentimine, ligipääs ja töökäskude andmed kasutavad sama serverit nagu veebikaart.

1. Paigalda APK Android 8 või uuemale telefonile. Kaart kasutab Android System WebView’d. Kui telefon pakub WebView või Chrome’i uuendust, paigalda see enne kasutamist.
2. Ava **RPE Töökaart** ja sisesta oma RPE Halduse HTTPS-aadress. Aadressil peab olema telefonis usaldatud sertifikaat ning RPE Haldus peab avanema selle juuraadressilt.
3. Logi sisse oma töökontoga, vali töö ja vajuta **Alusta tööd**. Asukoha küsimisel luba juurdepääs rakenduse kasutamise ajal. Täpne asukoht aitab lõigu läbimist hinnata.
4. Hoia töökaart esiplaanil ja ekraan aktiivne. Rakenduse **Server** menüüs saab muuta aadressi või ekraani ärkvel hoidmist. Telefoni lukustamisel ja teise äppi minnes võib GPS-i edastamine pausile jääda.

## Ehita ja allkirjasta

Vaja on JDK-d, Android SDK Platform 35, Android SDK Build Tools 35.0.0 ning utiliiti `zip`. Installi SDK paketid Android Studio SDK Managerist või käsuga `sdkmanager "platforms;android-35" "build-tools;35.0.0"`.

```sh
export ANDROID_HOME=/path/to/android/sdk
sh android/build-apk.sh /path/to/output
```

Vaikimisi ehitatakse eraldi rakenduse ID-ga **test-APK**. Skript hoiab testvõtit kaustas `android/.build`. Sama võtmega allkirjastatud pakett saab varasemat testpaigaldust värskendada.

Püsiva levituse jaoks määra `RPE_ANDROID_KEYSTORE`, `RPE_ANDROID_KEY_ALIAS`, `RPE_ANDROID_KEYSTORE_PASSWORD` ja `RPE_ANDROID_KEY_PASSWORD`. Hoia allkirjavõtit ning paroole väljaspool lähtekoodi.

Ehitusskript kontrollib APK allkirja. Telefoni vastuvõtukontrollis proovi sisselogimist, määratud lõiku, töö alustamist, asukoha luba, seisaku põhjust ja töö lõpetamist.
