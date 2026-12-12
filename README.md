# RPE Haldus

RPE Liikluskorraldus OÜ hinnapakkumiste koostaja. Rakendus töötab Synology NAS-is ja seda kasutatakse brauseris.

Pakkumised, Kaart, Töötajad, Märgiloend, Portaal ja Seaded avanevad ühisest päisest. Valitud jaotise vahekaardid kuvatakse päise teisel real. Kujundus kasutab seadme heledat või tumedat režiimi.

## Proovikäivitus Windowsis

1. Paigalda Visual Studio 2022 versioon 17.8 või uuem koos töökoormusega **.NET desktop development**, .NET 8 SDK ja Node.js 22 LTS. Pärast Node.js-i paigaldamist taaskäivita Visual Studio.
2. Paki kogu lähtekoodi ZIP lahti kirjutatavasse kausta ja ava **RPEHaldus.sln**. Vali **RPEHaldus** ning vajuta rohelist **Start**-nuppu või F5.
3. Visual Basicu käivitaja avab brauseris aadressi http://127.0.0.1:18573/. Loo esimesel korral kohalik administraator. Andmed jäävad projekti kausta `.rpe-local`. Prooviversioon kasutab eraldi andmeid ja ajastatud taustatööd on välja lülitatud. Kaardipõhjad ja teede laadimine vajavad internetti.
4. Muuda veebivaateid kaustas `public` ja värskenda lehte Ctrl+F5 abil. Serveri muudatuste järel käivita projekt uuesti. Peatamiseks kasuta Visual Studios Shift+F5. Kui brauser ei avane, vaata käivitaja aknas veateadet ja kontrolli pordi 18573 saadavust.

## Hooldustöö planeerimine

1. Ava **Kaart**, lisa piirkond ja ava kaardi seadetest **Töö planeerimine**. Lisa töötajad, tehnika ja autod. Auto juures märgi selle töötajad ja vali ikoon. E-postita kasutajale määra kasutajanimi ja parool.
2. Vali tööplaanis piirkond ja hooaeg. Lisa või vali tööliik. Lohista tehnika ja autod tööplaani. Valitud tööliigi juures loodud brigaad lisatakse sellesse plaani. Muul juhul lisa brigaad tööplaani käsitsi.
3. Kaardil vali hooaeg ja tööliik. **Tööalade haldamine** näitab valitud plaani tehnikat ja brigaade. Tehnika avamisel näed autosid koos töötajatega. Piiri joonistamisel märgi vähemalt kolm punkti. Piir salvestub aktiivse piirkonna juurde ja määrab selle kaardivaate ulatuse.
4. Mitme autoga brigaadi määramine loob iga auto kohta eraldi ülesande. Brigaadi liikmele, kes ei ole ühegi nende autoga seotud, tekib isiklik ülesanne. Koosseis fikseeritakse määramise ajal. Muudatusi saad teha töölõigu aknas.
5. GPS-i, pauside ja sõiduaja reeglid leiad **Töötajad → Hooldustööde reeglid**. Üldühenduse leiad kaardi seadete jaotisest **Haldus → GPS (Navirec)**. Konkreetse auto juures vali **Muuda → Navireci ühendus**, kontrolli ühendust, vali sõiduk ja salvesta seos. Auto oma token kasutab eraldi voogu. Üldühenduse kasutamiseks lülita selle jälgimine sisse.
6. **Seaded → Varukoopiad ja uuendused** lubab muuta veebirakenduse logo ning salvestada DSM-i paigaldussoovi. IP, port ja jagatud kaust kinnitatakse järgmises DSM-i uuendusviisardis. Kontrolli neid enne jätkamist. Varukoopiate lisasihtkoht peab toetama HTTPS PUT-i. Varukoopias on ka kontode ja ühenduste andmed. Kaitse sihtkausta ning määra seal eraldi säilitustähtaeg.

## Kiire pakkumine

1. Ava **Pakkumised → Uus päringust → Võta Outlookist** ja vali kiri. Rakendus analüüsib kohe kirja ja manuseid. Kirja saab ka kleepida või lisada .eml-failina. Lingitud dokumendid laaditakse taustal ning valmis failidega saad analüüsi korrata.
2. Kontrolli kliendi tähtaega, tööde kestust ja kollaseid ridu. Vali **Loo mustand ja ava kontroll**. Hinnad võetakse hinnakirjast või sisestatakse pakkumise ridadele.
3. Kontrolli ligipääsu kaardilt ja lisa ühesuunaline sõidukaugus. Tark Tee otsib silla teenumbri ja nime järgi ning arvutab sõidumarsruudi. Kaardi vaate kese, kohanimeotsing ja linnulennult arvutatud kaugus on hinnangud. Riigihanke tähtaeg kuvatakse kliendi tähtaja kõrval.
4. Lehel **Vaata ja saada** laadi alla pakkumise PDF ja kliendi kululoend. Ava e-kiri, kleebi kopeeritud kaaskiri ja lisa failid. Kui hind või ajutiste märkide kogus vajab kontrolli, saad juba samast vaatest kopeerida küsimused kliendile ja laadida alla mustandi.

Ajutiste märkide kinnitamiseks kasuta ehitusaegset skeemi või kontrollitud loendit. Kui DWG ei avane (näiteks AutoCAD 2007 vorming), tee tekstipõhine DXF või ekspordi ajutise skeemi plokid rakendusega AutoCAD (`DATAEXTRACTION`). ODA File Converter sobib eraldi kohalikuks DWG teisenduseks. Skaneeringuid ja pilte saad lugeda valikulise tehisaruga, kui vastav seade on sisse lülitatud ja analüüsis on valitud **Kasuta tehisaru**.

Kaardiotsing vajab võrguühendust. Tark Tee arvutab marsruudi päringu ajal kehtivate kaardiandmete järgi. Oma OSRM-i aadressi saab seadistada keskkonnamuutujaga `RPE_OSRM_URL`. Kontrolli pakkumise jaoks kavandatud ligipääsu algselt projekti- või kaardilingilt.

## Hanke ülevaade

Menüü **Pakkumised → Hanke ülevaade**: kleebi riigihangete registri link või kogu kiri lingiga (kui kiri küsib „too välja kohustused / mis masinaid vaja“, pakub ka **Uus päringust** kohe nuppu „Tee hanke ülevaade“) (rakendus laeb hanke andmed ja dokumendipaketi ise) või lisa dokumendid (ZIP, docx, pdf, xls, xlsx, odt, hankepass XML). Ülevaade avaneb **ekraanil** (nupp „Näita ülevaadet“: põhiandmed, mahud, tehnika, referentsid, kohustused, riskid, küsimused; „Kopeeri tekstina“) ja on alla laaditav PDF-ina või Excelina (lehed Lühidalt, Kokkuvõte, Kohustused, Pindalad ja masinad, Hinna arvutus): põhiandmed, tähtajad, kvalifikatsioon ja referentsid, kohustused teemade kaupa, sagedused, mahud, tehnika nõuded, raha ja riskid ning küsimused hankijale. Kui dokumentides on pindalad hooldusklassiti ja niitmise sagedus, arvutatakse niitmise maht, töötunnid ja niidukite arv (hinnang, eeldusi saab Excelis muuta) ning Exceli „Hinna arvutus“ leht. Ülevaade töötab igat liiki hangetega (haljastus, teehooldus, liikluskorraldus, ehitus jne): niitmisele omased arvutused tehakse ainult siis, kui dokumentides on hooldusklasside pindalad; muidu on Exceli lehed „Mahud ja tehnika“ ja „Hinnaread“. Kõigi hangete jaoks otsitakse ühiselt: hinna sisse kuuluvad kulud, suhtelised tähtajad (nt „4 kuud alates lepingu sõlmimisest“, „7 tööpäeva ette“), mahud jutust (nt „umbes 4 950 liiklusmärki“) ja hoiatus, kui dokumendi mahud on mittesiduvad. Tehisaru sisse lülitamisel (vaikimisi märgitud) koostab tehisaru tekstid sama ülesehituse ja stiiliga nagu näidisülevaade (lib/hange-naide.json): kaks paralleelset päringut (ülevaade ja kohustused), rakendus kontrollib tsitaadid, numbrid ja niitmiskorrad dokumentide vastu ning kirjutab kõrvalekalded Kokkuvõtte „Märkused“ alla. Ilma tehisaruta tehakse ülevaade reeglite järgi (tekstid on dokumendilaused, tõlgendused puuduvad).

## Kliendiportaal

Eraldi kliendiala aadressil `/portaal/` (RPE Pakkumiste sees, oma sisselogimisega – kliendid ei näe sisemist rakendust). **Portaal → Kliendid**: RPE loob konto ja saadab kutse (või kopeerid parooli määramise lingi ise). Klient saab:

- tellida teenust vormiga (haljasalad, talihooldus, tänavapuhastus, teed ja pinnas, jäätmed, konteinerid, puud, postiaugud, rammimine, ohutu töö teel, tehnika rent; fotod, soovitud aeg, kontakt),
- tellida **korduvalt / hooajalepinguga** (nädalas, kord 2 nädalas, kord kuus) – RPE kinnitamisel tekivad käigud, mida RPE märgib tehtuks või ära jäetuks,
- näha oma tellimusi ja staatust (vastuvõetud → kinnitatud → töös → tehtud), kirjutada sõnumeid, tühistada ja **korrata** varasemat tellimust,
- vaadata ja alla laadida pakkumisi, lepinguid, akte ja arveid ning pakkumine portaalis **kinnitada või sellest keelduda**.

**Portaal → Tellimused** on RPE vaade (staatus, märkus kliendile, sisemine märkus, käigud, dokumendid). Õigus „Kliendiportaal“ antakse Seaded → Kasutajad all. Uutest tellimustest ja kliendi vastustest antakse teada e-kirjaga (vaja SMTP-d; aadressid **Portaal → Seaded**).

Turvalisus: kliendi sessioon (`rpe_cid`) on sisemisest eraldi, klient näeb ainult enda andmeid, failid antakse alla ainult omanikule, sisselogimiskatsed on piiratud, lehel on range CSP. **Internetti ava ainult portaal**: sea Portaal → Seaded → „Ainult portaali port“ (või `RPE_PORTAAL_PORT`), suuna see pordisuunamise või pöördproksiga välja – sellel pordil on kättesaadav ainult `/portaal/` ja portaali API. Portaali andmed (`portaal/` andmekaustas) lähevad varukoopiasse.

## Tööjaotus (kaart)

Menüüst **Kaart** avad tööjaotuse kaardi (Maa-ameti ortofoto, Maa-ameti kaart või OSM). Vali piirkond (linn, vald, maakond – otsing nime järgi või kaardi praegune kaader) ja tööliik (talv: lume lükkamine, kõnniteed, libeduse tõrje; suvi: niitmine jne – oma tööliike saab lisada). **Klõpsa tänaval**: kogu tänav (kõik sama nimega teelõigud) valitakse, sellele määrad auto ja laiuse ning tänav värvub auto värvi. Shift+klõps lisab või eemaldab üksiku teelõigu (nt kõnniteed, mis OSM-is pole nimega), nupp **Joonista** laseb lõigu ise kaardile joonistada. **Autod**: nimi (Džiip, Hako, Avant…), mark, number, masina liik, värv ja juhi kontod. Värvi saab vaadata auto või tehtud/ootel järgi. Tänavageomeetria küsib server OpenStreetMapist (Overpass) korra piirkonna kohta ja hoiab vahemälus (`too/` andmekaustas); NAS vajab selleks internetti. Oma kaardiplaatide aadress: `RPE_TILE_URL`.

Piirkonna nupud on kaardi vasakul tööriistapaneelil; **+** avab piirkondade haldamise (oma piirkonna lisamine nime järgi või kaadrist, ümbernimetamine, kaadri uuendamine, kustutamine; kiirvalikus on Keila ja Viimsi vald). **Impordi nimekiri…** loeb objektide nimekirja (`nr; tänav; masin; laius; märkus`, Keila PDF-i 58 objekti on sisseehitatud): masin „Džiip“ → roheline, „Hako / Avant“ → punane, küsimärk, kaks masinat või labidas → segatöö (kollane); objektid on ⚠ märgiga, kuni need kaardil tänavaga siduda. Piirkonnal on oma töökirjeldus.

Õigused (Seaded → Kasutajad): **Kaart: planeerija** muudab tööjaotust, **Kaart: vaataja** näeb kogu töökaarti ja ajalugu, **Kaart: juht** avab oma töölõigud ning **Kaart: linn / tellija** avab ainult kontole lubatud piirkonnad. Iga muudatus läheb ajalukku (kes, mida, millal). **PDF väljavõte** sisaldab legendi, värvilist skeemi ja lõikude nimekirja.

## Mida see teeb

1. **Uus pakkumine päringust.** Kleebi Outlookist kogu kirjavahetus ja lisa manused. Rakendus leiab neist:
   - hanke numbri, objekti, kliendi, kontaktisiku, e-posti, tellija ja pakkumise tähtaja;
   - ehitusaja ja sulgemise kestuse (uuem kiri on täpsem kui vanem);
   - sobiva lahenduse (sulgemine ja ümbersõit, foorid, eesõigusmärgid või töömaa tähistus);
   - liikluskorralduse kohta käivad olulised laused ja lingid.

   Kui ühes kirjavahetuses on mitu hanget, tehakse igaühe jaoks eraldi pakkumine.
2. **Kliendi kululoend (.xlsx).** Kollasega märgitud read loetakse pakkumise ridadeks. Kui kollaseid lahtreid pole (peatöövõtja koondkululoend), võetakse liikluskorralduse peatüki read ja 70xxx artiklid. Hiljem saad sama faili alla laadida nii, et ühikhinnad ja maksumused on sisse kirjutatud.
3. **Word (.docx), OpenDocument (.odt, .ods), vana Excel (.xls), PDF ja .txt** loetakse tekstina. Neist leitakse näiteks sulgemise kestus, ümbersõidu pikkus ja teed, jalakäijate ja ühistranspordi nõuded ning liikluskorralduse peatükk. DXF-ist loetakse plokke ja tekste. Toetatud DWG-failidest loetakse plokke ja tekste otse. Skaneeringuid ja pilte loeb valikuline tehisaru.
4. **Küsimused kliendile.** Küsimused koostatakse puuduva info ja vastuolude põhjal. Näiteks kui kululoendis on tähiseid 23 tk ja projektis 21 tk, tehakse selle kohta küsimus. Küsimuste kirja saab Outlooki kleepida.
5. **Logi.** Iga analüüs salvestatakse: näha on etapid, loetud failid, leitud ja puuduv info ning vead. „Kopeeri logi“ annab teksti, mida saab edasi saata. Logi lehel on ka serveri logi.
6. **Tehisaru (valikuline).** Kui lisad seadetes Anthropic API võtme, loeb Claude kirja ja kõik manused läbi (PDF-id saadetakse otse). Seejärel täidab ta väljad, soovitab vahendid ja koostab küsimused. Võti on ainult NAS-is. Kui tehisaru analüüs ebaõnnestub, kasutatakse reegleid.
7. **Arvutus.** Rea 70901 summa koosneb vahendite rendist (kogus × kuud × kuuhind), paigaldusest, demontaažist, hooldustest, sõiduajast, transpordist (km), LK-projektist, kooskõlastusest, infotahvlitest ja juurdehindlusest.
8. **Väljund:**
   - kaaskiri kopeeritakse Outlooki koos tabeliga, avaneb e-kirjana või prinditakse PDF-iks;
   - kliendi kululoend tuleb tagasi täidetud kujul;
   - kululoendi saab alla laadida ka CSV-na.
9. **Pakkumiste nimekiri** staatustega mustand, saadetud, võidetud ja kaotatud. Seal on otsing ja koopia tegemine.
10. **Hinnakiri ja seaded** on ühised kõigile pakkumistele. Rakendusele saab panna ka parooli.

11. **Märgiloendaja** (leht „Märgid“). Lae üles liikluskorralduse skeem (vektor-PDF): rakendus loeb joonise tekstikihist iga märgi juures oleva tähise (351, 158, 686a …), loendab need kokku ja annab tabeli (märk, nimetus, rühm, kogus, info), mida saab muuta ja Excelina alla laadida. Legend ja tiitliplokk jäetakse välja. Märki, mille juures tähist pole, ja ühe tähise all virnastatud märke ei saa eristada – kontrolli arvud skeemi vastu. Pööratud lehed (tiitliplokk ja legend 90°) on toetatud, lisatahvlid (8xx) loetakse, kiiruspiirangu number (nt 351 30 km/h) võetakse märgi juurest. Programm hindab ka märgikohtade (postide) arvu – lähestikku olevad tähised on üks koht – ja saab sellega täita hinnapakkumise lisaread. Tundmatule tähisele tabelis antud nimi jääb kataloogi meelde. **Täpseim viis** on AutoCADi plokkide loend: käsk `DATAEXTRACTION` → ainult plokid → omadused Name, Count ja atribuudid (TÄHIS, MÕÕT, KIIRUS) → väljund .csv või .xlsx → lae see märgiloendajasse. Tähis võetakse atribuudist või ploki nimest (nt „LM_351“); ülejäänud plokid seod ühe korra tähisega või märgid „-“ (pole märk) ja seos jääb meelde. Märkide nimesid saab täiendada ka failiga `margikataloog.json` andmekaustas: `[{"kood":"351","nimi":"Kiiruspiirang","info":"…"}]`.

12. **Märkide hinnapakkumine.** Märgiloendaja tabelist saab koostada hinnapakkumise RPE Exceli põhjal: logo, rekvisiidid ja kokkuvõte jäävad alles, märgiread ja lisaread (kujundus, klamber, post, vundament, paigaldus, transport) täidetakse ja vajadusel lisatakse ridu. Iga märgi hind, mõõt ja materjal jäävad meelde. Põhja saab vahetada lehel Seaded.
13. **Pakkumiste kustutamine.** Nimekirjas saab märkida mitu pakkumist ja need kustutada. Kustutatud pakkumised leiad filtrist „Kustutatud“ ja saad need taastada.

14. **Kasutajad.** Esimesel avamisel luuakse admin. Admin lisab menüüs **Kasutajad** teisi kasutajaid (admin või tavakasutaja), muudab rolli, lülitab kasutaja välja, kustutab, määrab parooli või saadab kutse/taastamislingi e-postiga. Tavakasutaja teeb pakkumisi ja kasutab märgiloendajat; seadeid, kasutajaid ja hinnakirja muuta ei saa. Iga pakkumise juures on koostaja nimi. DSM-i peamenüüs on adminidele eraldi otsetee **RPE Haldus – kasutajad**.
15. **Parooli taastamine.** Sisselogimisel „Unustasid parooli?“ saadab e-postiga lingi (kehtib 2 tundi). E-posti saatmiseks seadista **Seaded → E-post** SMTP server (nt smtp.zone.eu 465 SSL või smtp.office365.com 587 STARTTLS) ja vajuta „Saada testkiri“.

16. **Märgid pakkumisse.** Märgiloendi nupp „Lisa märgid rendipakkumisse“ lisab loendatud märgid olemasoleva või uue pakkumise rendivahenditeks (hinnakirja „Ajutine liiklusmärk“, 684 → tõkestustahvel, 686 → püsttähis; kuud = pakkumise ehitusaeg) ning soovi korral postid ja vundamendid lisateenusteks. Sama skeemi uuesti lisamine asendab varem märgiloendist lisatud read. Vaja on nii Märgiloendaja kui ka Pakkumiste ligipääsu.
17. **Märgid tehisaruga.** Kui tehisaru on sisse lülitatud, loeb „Loe tehisaruga“ ka skaneeritud skeemi või pildina joonistatud märgid (PDF, PNG, JPG). Read tulevad tabelisse märkega „tehisaru“ – kontrolli need üle. Kui rakendus DWG-d ei ava, kuvatakse eelvaade ja juhis joonise salvestamiseks loetavamasse vormingusse.

### Kuidas kontrollida märkide koguseid pakkumises

1. Lisa **Uus päringust** vaates kliendi kululoend, eritingimused, seletuskiri ja võimalusel ehitusaegne märgiskeem. Vaata jaotisest **Mis failidest leiti** üle loetud nõuded, tuvastatud tähised ja failid, mille lugemiseks on vaja teist vormingut.
2. Loe ajutine skeem **Märgiloendis**. Tekstikihiga PDF, DXF ja AutoCADi `DATAEXTRACTION`-iga eksporditud plokkide CSV või XLSX töötavad ilma tehisaruta. Skaneeritud PDF-i või pildi puhul lülita tehisaru sisse lehel **Seaded → Tehisaru** ja kasuta **Loe tehisaruga**.
3. Kontrolli skeemi vastu märkide tüübid, kogused ja kasutusaeg. Vali **Lisa märgid rendipakkumisse** ning vaata, et samad märgid ei jääks ka tüüpskeemi hinnanguna topelt arvestusse. Märgi rendivahendite jaotises kogused kontrollituks. Püsiv asendiplaan ja ümbersõidu marsruut aitavad lahendust mõista, kuid ajutiste märkide koguste aluseks on ehitusaegne skeem või kinnitatud loend.
4. Kontrolli kululoendis pakutavad read ja täida hinnad. Kui pakutava rea hind puudub või rendikogused on kontrollimata, näitab rakendus enne väljundite loomist hoiatust.

Kui DWG lugemine ebaõnnestub, salvesta AutoCADis käsuga `SAVEAS` DXF-koopia või kasuta tekstikihiga PDF-i.

18. **Tööajad Telegramist (valikuline).** Tööajad → Telegram: loo @BotFatheris bot (`/newbot`), lülita `/setprivacy` → Disable, kleebi token, lülita kogumine sisse, lisa bot objektide gruppidesse ja kirjuta grupis `/objekt Viimsi`. Bot küsib Telegramilt uusi sõnumeid ise (long polling) – porte avama ega domeeni vaja pole. Tunnid ilmuvad kuu ülevaatesse ja Excelisse allikaga „Telegram“; WhatsAppi import töötab edasi ja sama vahetust kaks korda ei arvestata. Sõnumid: andmekaust `tooajad-telegram/`, seis `telegram.json`.
19. **Tööaegade reeglid.** Tööajad → Reeglid: lõuna mahaarvamine, kas loeb tekstis kirjutatud või sõnumi aeg, öövahetuse jagamine päevade vahel, kes võib teise eest teatada, „kohal/valmis/koju“ sõnad, pikim vahetus ja ainult kestusega teated. Kehtivad uutele importidele, Telegrami andmetele ja käsitsi muudetud aegadele.
20. **„See päring loeti valesti“.** Uue päringu tulemuste ja pakkumise juures saab kirja, manuste teksti ja parandatud väljad salvestada testjuhtumiks (soovi korral anonüümseks). Admin laadib need alla lehel **Seaded → Logid → Tagasiside**.
21. **Tehisaru + reeglid.** Tehisaru saab reeglite tulemuse ja kinnitab või parandab iga välja; kui need erinevad, näed mõlemat väärtust ja valid õige.
22. **Õppimine.** Saadetud pakkumise parandused (vahendid, hooldused, lahendus, kululoendi read) jäävad meelde; kui sama parandust on tehtud vähemalt kaks korda, teeb uus pakkumine selle ise („Kohandatud varasemate pakkumiste põhjal“, saab tagasi võtta). Kokkuvõttes on sama lahenduse võidetud ja kaotatud pakkumiste rea 70901 mediaan.
23. **Etapid ja variandid.** Etapiviisiline sulgemine („4 etappi × 3 nädalat“, „I etapp … II etapp …“) arvestab sulgemise kogukestust ja ümberseadistusi ning kaaskiri loetleb etapid. Variandid (foorid, eesõigusmärgid, reguleerijad, öine töö) tulevad kaaskirja võrdlustabelina.
24. **Päringud e-postist** (Seaded → Sissetulevad päringud, admin). Rakendus kontrollib IMAP-postkasti (vaikimisi iga 5 min), loeb iga uue kirja koos manustega (ka edastatud kirjad ja „Forward as attachment“) sama analüüsiga mis „Uus päringust“ ja loob iga hanke kohta pakkumise mustandi (koostaja „E-post“, nimekirjas märk „Uus e-postist“ kuni esimese muutmiseni). Algne kiri salvestatakse (.eml) ja toiming läheb tegevuste logisse. Seadistus: server (nt imap.zone.eu, 993, SSL/TLS), kasutaja ja parool (parool on ainult kirjutatav), kaust (INBOX), lubatud saatjad (valikuline, nt `@rpe.ee, nordecon.ee`) ja mis kirjaga pärast teha: „Märgi loetuks“ (loeb ainult lugemata kirju) või „Tõsta kausta“ (nt „Töödeldud“; siis loetakse kõik kaustas olevad kirjad). Kasuta eraldi postkasti (nt paringud@rpe.ee) ja suuna päringud sinna. Microsoft 365 / Outlook.com ei luba IMAP-i parooliga (ainult OAuth2) – suuna kirjad mõnda teise postkasti. Gmail: rakenduse parool. „Testi ühendust“ ja „Kontrolli kohe“ on samas vaates. Salvestatud kirja (.eml) saab lohistada ka „Uus päringust“ lehele; Outlooki .msg-faile ei loeta.
25. **Tähtaegade meeldetuletused** (Seaded → Teavitused). Igal hommikul (vaikimisi 08:00 Eesti aja järgi) saab iga koostaja e-kirja oma mustanditest, mille tähtaeg on N päeva jooksul või möödas, ja saadetud pakkumistest, mille tähtaeg on N päeva jooksul; soovi korral ka adminid ja lisaaadressid. Vajab seadistatud e-posti (SMTP). Sama info on pakkumiste nimekirja kohal kõigile.
26. **Automaatne varukoopia** (Seaded → Süsteem ja varukoopia). Igal ööl (vaikimisi 02:30) tehakse kogu andmekaustast zip-fail (sama sisu mis „Laadi varukoopia alla“) ja alles jäetakse viimased N (vaikimisi 14). Vaikimisi kaust on `/var/packages/RPEPakkumised/var/varukoopiad` (kustub paketi eemaldamisel!), kindlam on NAS-i ühiskaust, nt `/volume1/backup/rpe`. Selleks anna DSM-is paketile õigus: **Juhtpaneel → Jagatud kaust → vali kaust → Muuda → Õigused → rippmenüüst „Süsteemi sisekasutaja“ → RPEPakkumised → Loe/Kirjuta**. Sama kausta saab varundada Hyper Backupiga. Viimase varukoopia aeg ja suurus on näha Halduses; seal on ka „Tee varukoopia kohe“.
27. **Uuenduste kontroll** (Seaded → Süsteem ja varukoopia). Haldus näitab paigaldatud versiooni ja (kui lubatud) GitHubi viimast versiooni koos SPK lingiga. Privaatse repo jaoks tee GitHubis **fine-grained token**: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token → Repository access: Only select repositories → RPE_pakkumised → Permissions: **Contents: Read-only** → kopeeri token (algab `github_pat_`) seadetesse. Uue versiooni väljaandmiseks: tõsta `package.json` versioon, `git tag v0.13.0 && git push origin v0.13.0` – GitHub Actions jooksutab testid, ehitab SPK ja teeb Release'i, mille küljes on .spk.

28. **Kirja lingid** („Uus päringust“ → kaart „Lingid kirjas“). Kui kleebid kirja, leiab rakendus selle lingid ja laadib dokumendid taustal ise alla: **Objekti asukoht** (kaardilingi marker või Tark Tee sillakiht → koordinaadid → pakutav sõidukaugus), **Tellija projektdokumentatsioon** (Nextcloudi/ownCloudi jagamislink `…/s/<kood>`, ka parooliga), **Hanke alusdokumendid** (riigihangete register: hanke nr, hankija, nimetus, tähtaeg, maksumus, CPV ja dokumendipakett), Google Drive, Dropbox, OneDrive/SharePoint, WeTransfer (parima võimaluse piires) ja otsesed faililingid. Lingid leitakse ka Outlooki SafeLinksi, `<…>` ja `[tekst](link)` kujul. Kirjas lingi juures olev kasutaja/parool („parool: …“, „salasõna on …“, PIN) kasutatakse ainult selle lingi jaoks ja hoitakse ainult mälus; kui see puudub, küsib kaart parooli. Alla laaditakse olulised failid (seletuskiri, liikluskorraldus/LK, kululoend, eritingimused, asendiplaan; ZIP-id pakitakse lahti), ülejäänud on loetelus – linnukesega saab juurde valida. Esmane reeglipõhine lugemine ootab lingifaile kuni 1 s; hiljem valmis saanud failidega saab analüüsi korrata („Analüüsi uuesti koos lingitud failidega“). Failid loetakse täpselt nagu manused (ka tehisarule); jagamisest leitud kululoend saab kliendi kululoendiks. Allalaaditud failid on **ajutised** (vaikimisi 7 päeva, **Seaded → Süsteem ja varukoopia → Allalaadimised**: kaust, päevad 1–30, piirid, „Kustuta kõik kohe“); pakkumise juurde jäävad kliendi kululoend ja „Jäta alles“ failid, ülejäänud saab pakkumise kaardilt „Laadi uuesti lingilt“. Ajutisi faile varukoopiasse ei võeta. E-postist saabunud päringutel laaditakse lingid samuti (seadetes välja lülitatav).

Kõik kuupäevad kuvatakse kujul pp.kk.aaaa (brauseri keelest sõltumata); kuupäeva saab sisestada ka lühidalt („16.12“) või kujul 2026-12-16. Tunnid kuvatakse komaga (10,33), sisestada võib nii koma kui punktiga.

Kõik, mida rakendus leiab, tuleb üle vaadata. Lugemine on reeglipõhine; tehisaru kasutatakse ainult siis, kui see on seadetes sisse lülitatud.

## Paigaldamine Synology NAS-i (SPK)

1. **Package Center → Node.js v20**: paigalda, kui see puudub.
2. Laadi alla `RPEPakkumised-*.spk`. Selle leiad GitHubi **Actions → SPK pakett → Artifacts** alt või **Releases** alt. Paketi saad ehitada ka ise käsuga `sh build-spk.sh`.
3. **Package Center → Manual Install (Käsitsi paigaldamine)** → vali .spk fail. Kinnita hoiatus kolmanda osapoole paketi kohta.
4. Ava `http://<NAS-i-IP>:8573` või DSM-i peamenüüst **RPE Haldus**.
5. Ava **Seaded** ja määra parool. Seejärel täida **Hinnakiri**.

Andmed asuvad kaustas `/var/packages/RPEPakkumised/var/data`. Need säilivad uuendamisel. Varukoopia saad alla laadida lehelt **Seaded → Varukoopia**.

Port valitakse paigaldusviisardis: viisard näitab NAS-i vabu porte ja pordi saab ka ise sisestada. Hiljem saab porti muuta lehel **Seaded → Port** ilma taaskäivituseta. Teine võimalus on kirjutada number faili `/var/packages/RPEPakkumised/var/port` ja paketi taaskäivitada.

## Varuvariant: Container Manager (Docker)

```
docker compose up -d --build
```

## Arendus

```
node server.js          # http://localhost:8573, andmed ./data
node test/run.js        # e-kirja, märgiloendaja ja Exceli testid
node test/users.js      # kasutajad, sisselogimine, parooli taastamine (võlts-SMTP)
node test/hange-ai.js   # hanke ülevaate tehisaru võlts-API-ga; Rapla näidisega võrdlus (test/private)
node test/hange.js      # hanke ülevaade: .xls, hankepass, liigitus, mahud, PDF ja Excel
node test/office.js     # kululoendi (xlsx) lugemine/täitmine, docx ja pdf tekst (soffice olemasolul ka valemite kontroll)
node test/parse.js      # päringu lahtilugemise täpsus kuldstandardi vastu (-v erinevused, --update uus piir)
node test/offer.js      # pakkumise arvutus ja kaaskiri
node test/too.js        # tööjaotus kaardil: õigused, lõigud, Overpass-vahemälu (võlts-API), tehtud, PDF
node test/portaal.js    # kliendiportaal: õigused, andmete eraldatus, tellimused, käigud, dokumendid, CSP
node test/w3.js         # märgid → pakkumine, tehisaru märgid, DWG eelvaade, tööaegade reeglid, Telegram (võlts-API)
node test/w2.js         # tagasiside testjuhtumid, tehisaru + reeglite vastuolud, õppimine, etapid, variandid
RPE_FEEDBACK_DIR=tagasiside node test/parse.js -v   # Seaded → Logid → Tagasiside zip-i juhtumid (eraldi, piiri ei mõjuta)
node test/w4mime.js     # e-kirjade (MIME) lugemine, kuupäevad pp.kk.aaaa
node test/w4imap.js     # IMAP-klient võlts-serveri vastu, päringud e-postist läbi rakenduse
node test/w4sched.js    # ajastaja (võltskell), tähtaegade meeldetuletused (võlts-SMTP)
node test/w4backup.js   # automaatne varukoopia, uuenduste kontroll (võlts-GitHub)
node test/w4index.js    # pakkumiste indeks: 3000 pakkumist enne/pärast
node test/e2e.js        # läbiv test: kogu rakendus võlts-välisteenustega (õigused, päring → saatmine → versioon/õppimine, märgid, e-post, varukoopia, Telegram, taaskäivitus)
node test/links.js      # kirja lingid: Google Maps, Nextcloud, riigihangete register, Drive, Dropbox, SafeLinks, SSRF, koristus (võltsserverid)
sh build-spk.sh         # dist/RPEPakkumised-<versioon>.spk
```

Rakendusel pole väliseid sõltuvusi, vaja on ainult Node.js 18 või uuemat.

### Kaart ja tööriistad

**Kaart** avaneb põhimenüüst. Vasakult saab valida piirkonna ja tööjaotuse tegevused. Telefonil avab paneeli **Näita tööriistu**. Legend näitab aktiivseid kihte.

Otsi linna väljal **Piirkonnad**, vali vaste ja vajuta **Vali piirkonnaks**. Salvestatud piirkondi saab avada samast paneelist. Kui piirkondi on üle nelja, kuvatakse need rippvalikus. Käsuribal on taustakaart, kihid ning import ja eksport. Edenemise ja kihtide laadimise teated on kaardi all.

OpenStreetMapist tulevad sõiduteed, kõnni- ja kergliiklusteed, parklad, platsid, peatused, ülekäigurajad, foorid ning asutused. Katastripiirid tulevad Maa- ja Ruumiameti WMS-ist. Parkla ligipääsu tüüp põhineb OpenStreetMapi andmetel. Täpsed kasutusõigused kontrolli kohapeal.

**Värskenda kihte** küsib andmed uuesti. Kihtide laadimiseks vajab NAS internetiühendust. Tõrke korral kasutatakse sama piirkonna varem laaditud andmeid, kui need on olemas. **Diagnostika** kontrollib ühendust kaarditeenustega. Taustakaardi valik jääb brauserisse meelde. **Kaardi seaded** võimaldab valida vaikimisi tausta ja sisestada teenusepõhiseid API võtmeid.

Suurel tööpiirkonnal, näiteks Viimsi vallas, avaneb esmalt kogu piirkonna taustakaart. Teid ja objekte laaditakse nähtava ala kaupa. Kui kuvatakse suumimise teade, suurenda kaarti soovitud töökoha ümbruses. Kohanimeotsing kasutab Eesti aadressiotsingut ja OpenStreetMapi Nominatimi.

Planeerija saab käsuga **Vali tänav** siduda tänava tööga või käsuga **Joonista** määrata lõigu ise. Klõps värvitud lõigul avab andmed. Tehnika valik näitab selle masinaga seotud töid.

### Talihoolduse töökatvus ja ilm

- **Kaart → Kaardi seaded → Haldus → GPS (Navirec).** Sisesta oma Navireci API token ja vajuta **Salvesta ja testi ühendust**. RPE Haldus kontrollib uut tokenit enne salvestamist. Seo masinad tööplaani autode muutmisvaates ja lülita vajalikud masinad jälgimisele. Saha jälgimiseks vali masina tegelik andur, märgi liigiks **Sahk**, määra tingimus, mis tähendab **sahk all**, ja salvesta andur. **GPS diagnostika** näitab ühenduse olekut, viimast asukohta, süüdet ja töösignaali.
- **Kaart → Tööde ülevaade.** Vali kuupäevad, masinad ja GPS-koridori laius. **Töökatvus** ühendab sama objektiga seotud masinate jäljed. **Saha ja töösignaali ajad** näitab mõõdetud olekuid ja nende kestust. Pikemad andmekatkestused on tähistatud teadmata olekuna. Piirkonna filter piirab masinate kuvatavaid ajaloojälgi ja olekuaegu tööpiirkonna kaadriga. **Näita kaardil** avab ajalookihi, **CSV** laadib alla filtreeritud objektid või kuvatud olekuvahemikud.
- **Kaart → Kaardi seaded → Tööliigid.** Vali tööliigi **Hooldusrühm** tegeliku hooldusplaani järgi. Seisunditaseme kihid kasutavad neid tööliike. Hooldusrühma järgi saab tööde ülevaadet filtreerida.
- **Kaart → Ilm ja teeolud.** Kaardil on kohe näha õhutemperatuur, tuul, sadu ja lumi. TarkTee värske lume- või libedushoiatus ilmub ilmapaneelis koos mõõtejaama nimega ja vastava kaamera pildi all. Lisa piirkonna kaamerad valikus **Kaamerate seaded → Impordi teekaamerad**. Nupp **Ilm ja teeolud** avab 48 tunni prognoosi, päevavaate, kuni 93-päevase ajaloo väljavõtte ja **Teeilmajaamad** koos mõõteaegadega.

**Auto asukoha jagamine ilma tööseansita.** Ava **Kaart → Kaardi seaded → Autod**, märgi auto juht ja vali väljal **GPS-allikas kaardil** tema telefon. Ilma määratud töölõikudeta juht saab HTTPS-aadressil vajutada **Jaga GPS-i**, valida auto ja lubada asukoha. Planeerija ja töökaardi vaataja näevad autot kihis **Autod reaalajas (GPS)**. Viimane asukoht aegub minutiga, kui telefon lõpetab asukoha saatmise.

### Tellija kaart ja töökäik

- **Tellija konto.** Ava **Seaded → Kasutajad**, vali **Kaart: linn / tellija** ja märgi **Tellija lubatud piirkonnad**. Tellija saab kaardil lõigu valida, saata probleemi, märkuse või soovituse ning jälgida enda teate olekut. **Teehoiatused** näitavad teateid planeerijale ja vastava lõigu töötajale. Planeerija märgib teate töösse või lahendatuks.
- **Töötaja määramine.** Anna kontole õigus **Kaart: juht**. Vali lõigu muutmisel või mitme lõigu korraga muutmisel **Töötaja**. Isiklik määrang lubab tööd ka ilma autota. Valik **Auto järgi** kasutab autole määratud töötajaid.
- **Töö telefonis.** Ava kaart HTTPS-aadressilt, vali punane töölõik ja vajuta **Alusta tööd**. Asukohaõigusega telefon saadab GPS-punkte aktiivse töö ajal. Viie minuti jooksul ühes kohas seismisel vali **Labidatöö**, **Puhkepaus** või **Muu**. Lõpus vajuta **Lõpeta töö** ja vali, kas lõik sai valmis. Hoia kaart GPS-i edastamiseks esiplaanil.
- **Planeerija Töökäik.** Kaardi all avab **Töökäik** aktiivsed ja lõpetatud tööseansid, ajad, seisaku põhjused ning kaardijäljed. Lõpetatud tööseansse koos jälgedega säilitatakse kuni 30 päeva, maksimaalselt 500 seanssi.
- **Android.** Test-APK ja ehitusjuhend kasutavad sama HTTPS-aadressi ja RPE Halduse kontot. Rakenduse lähtekood on kaustas [android](android/README.md).

**Avalik kaart:** `/kaart` näitab ilma sisselogimiseta ainult piirkondi, mille planeerija on **Kaardi seaded → Piirkonnad → Avalik kaart** all eraldi avaldanud. Avalikus vaates on lõigu asukoht ja töö olek.

### Synology konteiner eraldi IP-aadressiga

Kasuta oma NAS-i protsessorile vastavat `RPEHaldus-Container-…spk` paketti. `amd64` sobib 64-bitisele Intelile või AMD-le, `arm64` 64-bitisele ARM-ile. Vaja on DSM 7.2.1 või uuemat ning Container Managerit (vähemalt 20.10.23-1432). SPK sisaldab nii rakenduse kui ka Node.js 22 konteineripilti. DS214+ saab kasutada varukoopiate sihtseadmena.

1. Tee praeguses rakenduses **Seaded → Varukoopiad ja uuendused → Laadi varukoopia alla**.
2. Loo DSM-is eraldi jagatud kaust, näiteks `/volume1/RPE`. Anna ainult sellele kaustale süsteemi sisekasutaja **RPEPakkumised** lugemis- ja kirjutamisõigus. Samal NAS-il uuendamisel kasuta **Manual Install** olemasoleva paketi peal. Värskel paigaldusel peab valitud kaust olema paketikontole kirjutatav.
   Kui DSM ei saa valitud kausta avada, kontrolli `Shared Folder → Edit → Permissions` all, et rippmenüüs **System internal user** on kontol **RPEPakkumised** õigus **Read/Write** just valitud kaustale. Kui kasutasid juba vana paigalduspaketti ja DSM kuvab **Repair**, kasuta uuema SPK failiga uuesti **Manual Install**.
3. Vali viisardis NAS-i jagatud kaust nime ja köite järgi. Kui kaust pole loendis, sisesta täielik tee nagu `/volume2/RpeHaldus`. Sisesta vaba IPv4 väljaspool DHCP-vahemikku, alamvõrk CIDR-kujul ja võrgulüüs. Tühja võrguliidese välja puhul proovib paigaldaja selle lüüsi marsruudi järgi leida. Näidis `192.168.10.110`, `192.168.10.0/24`, `192.168.10.1`, `eth0`, `/volume1/RPE`. Asenda näidisväärtused enda võrgu omadega. Vaikimisi port on 8573.
   Kui Container Manageris on juba sama kohtvõrgu alamvõrguga macvlan- või ipvlan-võrk, sisesta selle nimi **Olemasolev Docker-võrk** väljale. Siis kasutab RPE seda võrku ja määrab seal oma IPv4-aadressi. Docker peab lubama valitud aadressi selles võrgus. Olemasolevat võrku DSM paketi seiskamisel või eemaldamisel ei kustutata.
4. Rakendus kopeerib eelmise paigalduse andmed alamkausta `rpe-haldus/data` ning varasemad paketis hoitud ZIP-id alamkausta `rpe-haldus/varukoopiad`. Mõlemad koopiad kontrollitakse enne kasutuselevõttu. Kui sihtkaust sisaldab juba teisi andmeid, paigaldus peatub. Algne andmekaust jääb alles. Kui eelmise konteineri andmekaust pole loetav, peatub paigaldus. Konteiner töötab DSM-i paketikonto UID all ning näeb ainult oma andmete ja varukoopiate katalooge.
5. Ava `http://<konteineri-IP>:8573/` teisest kohalikus võrgus olevast seadmest. Macvlan annab konteinerile oma IP ning samal NAS-il töötav pöördproksi ei pruugi selle aadressini pääseda. Võrgu seadistus eeldab, et NAS-i liides ja kohtvõrk lubavad konteineri MAC-aadressi.

Konteiner salvestab kasutajakontod ja töökaardi põhiandmed SQLite'i. Olemasolevad JSON-andmed imporditakse nende esimesel lugemisel. Pakkumised ja dokumendid säilivad rakenduse andmekaustas. Varukoopiad valmivad kausta `rpe-haldus/varukoopiad` ning sisaldavad ka SQL-is olevaid andmeid. Kasutajakontosid saab salvestada ka eraldi ZIP-failina. Allalaetavatele varukoopiatele kehtivad rakenduse administraatori õigused. Paketi uuesti paigaldamisel vali sama jagatud kaust, et säilinud andmed uuesti kasutusele võtta.

Kaameragalerii avamiseks vajuta kaardil **Kaamerad**. Kaamerapildid uuenevad galeriis iga minuti järel. Pildianalüüsiks seadista tehisaru võti ja lülita pildianalüüs sisse **Kaart → Seaded → Teavitused**. Analüüs kasutab perioodilisi kaadreid ja seda saab ka käsitsi käivitada. TarkTee mõõtmised kuvatakse eraldi. Pildihinnang ei kinnita mõõdetud libedust.

Konteineri SPK ehitamiseks loo oma arhitektuuri pilt sildiga `rpe-haldus:<versioon>-<amd64|arm64>`, paki see käsuga `docker image save … | gzip > rpe-image.tar.gz` ja anna käsule `npm run spk:container -- <amd64|arm64> rpe-image.tar.gz`.
