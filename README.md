# Keikkajako

Sijaisjärjestelyt kotisiivoukseen. Kun siivooja ilmoittaa aamulla sairastuvansa, työnjohtaja näkee yhdellä
painalluksella, kuka hoitaa kunkin keikan, mitä se maksaa ja mitkä keikat pitää siirtää. Asiakas- ja
siivoojaviestit syntyvät valmiiksi.

Demo Kotova Oy:n Software Developer Trainee -ennakkotehtävään. Kaikki tiedot ovat kuvitteellisia, eikä
viestejä lähetetä oikeasti.

**Demo:** keikkajako.vercel.app

| Rooli | Tunnus | Salasana |
|---|---|---|
| Työnjohtaja | `tyonjohtaja@keikkajako.demo` | `Keikkajako-demo-2026` |
| Siivooja (Sanna) | `sanna@keikkajako.demo` | `Keikkajako-demo-2026` |

Kirjautumissivun "Demotunnukset"-napit kirjaavat suoraan sisään. Roolit voi avata vierekkäisiin välilehtiin.

---

## Kokeile kolmessa minuutissa

Demo toimii joka päivä. Viikonloppuna se näyttää seuraavan arkipäivän, ja ruudulla kerrotaan siitä.
Demo on yhteinen kaikille kokeilijoille: **Demon ohjaus → Nollaa demo** palauttaa sen lähtötilaan.

**Normaali työnkulku: päivä etenee**
1. Kirjaudu työnjohtajana ja avaa **Avaa Sannan puhelinnäkymä**. Kirjaudu uudessa välilehdessä Sannana.
2. Paina Sannan näkymässä **Aloita keikka** ja sitten **Merkitse valmiiksi**. Työnjohtajan taulussa keikka
   muuttuu käynnissä olevaksi ja sitten valmiiksi ilman sivun päivitystä, ja otsikko (esim. "18 keikkaa tänään. 1 tehty,
   0 käynnissä, 17 tulossa.") ja edistymispalkki päivittyvät.

Taulun välilehdiltä näkee myös tulevan työviikon (tämän päivän ja neljä seuraavaa arkipäivää).
**Käsin siirto:** vedä keikka taulussa toisen siivoojan riville tai toiseen aikaan, tai klikkaa sitä. Ennen
tallennusta aukeaa vahvistus, jossa näkyvät tarkistukset ja lähtevät viestit. Päällekkäisyys, sairas tai vapaalla
oleva siivooja ja allergiasääntö estävät siirron. Ajoajan riittämättömyys on varoitus, jonka työnjohtaja voi ohittaa.
Jos siirto pidentää siivoojan sovittua työpäivää tai menee työvuoron ulkopuolelle, sama sääntö kuin
sijaisehdotuksessa pätee: työnjohtajan on vahvistettava, että hän on sopinut siirrosta siivoojan kanssa, ennen kuin
siirto tallentuu ja viestit lähtevät. Palvelin tarkistaa vahvistuksen uudelleen.

Taulun alla **Viikon tilanne** näyttää kaksi kaaviota: varatut tunnit päivittäin suhteessa käytettävissä olevaan
työaikaan sekä sairastumiset viikoittain. Kuormitus lasketaan oikeista keikoista, joten se muuttuu, kun keikkoja
siirretään tai perutaan. Sairastumisten aiemmat viikot ovat esimerkkidataa, kuluva viikko tulee oikeista
ilmoituksista.

**Sijaisjärjestelyt-raportti** taulun alla kokoaa viikon hyväksytyt ehdotukset: sairastumiset, samana päivänä
hoidetut ja siirtyneet keikat, säilynyt liikevaihto ja sijaisten oikea lisäkulu (km-korvaus ja ajoaika) sekä
jälkikäteen tulleet kieltäytymiset, peruutukset ja käsin siirrot. **Lataa CSV** antaa luvut taulukkolaskentaan.

**Poikkeus: siivooja sairastuu**
3. Avaa ruudun oikeasta alakulmasta **Demon ohjaus** ja paina **Simuloi Liisan sairastumisilmoitus**.
   (Paneeli on oletuksena suljettu, jotta työnjohtajan näkymä näyttää oikealta työkalulta.) Taulun yläpuolelle
   ilmestyy poikkeusilmoitus: Liisalla on tänään kolme keikkaa ilman tekijää. Paina **Näytä ehdotus sijaisista**.
4. Lue ehdotus: kaksi keikkaa saa sijaisen, ja jokaisella valinnalla on euromääräinen perustelu.
   Kumpulan keikka myöhästyy yli 30 minuuttia, joten asiakkaalta pitää varmistaa oven avaus.
   Allergikkokodin keikka siirtyy, koska ainoa lähellä oleva vapaa siivooja tulee koirataloudesta.
5. Paina **Hyväksy ja lähetä viestit**. Sannan puhelimeen ilmestyy uusi sijaiskeikka, jonka hän voi aloittaa
   kuten muutkin, ja lähtevät viestit näkyvät työnjohtajan sivulla.
6. **Vastaukset:** Sanna näkee puhelimessaan pyynnön (**Otan keikan** / **En pysty**). Jos hän kieltäytyy,
   järjestelmä etsii heti toisen sijaisen tai ehdottaa asiakkaalle uutta aikaa. Työnjohtajan "Odottaa vastausta"
   -listassa kirjataan asiakkaan vastaus siirtoon: **Asiakas hyväksyi** varaa ajan, **Ei sovi** ehdottaa seuraavaa
   vapaata aikaa.
7. Avaa taulun välilehti **ti** (tai seuraava arkipäivä): allergiakodin siirtoehdotus näkyy siellä katkoviivalla
   ehdotetun siivoojan rivillä, kunnes asiakas vastaa.
8. **Nollaa demo** palauttaa lähtötilanteen.

## Ratkaistu ongelma

Kotisiivouksessa vakioasiakkaalla on yleensä sama siivooja. Kun tämä sairastuu aamulla, työnjohto joutuu
nopeasti päättämään, kuka ehtii minnekin, ketä asiakkaita pitää informoida ja mitkä keikat siirtyvät.
Tähän kuluu puhelinaikaa juuri silloin, kun päivä on alkamassa. Kun yritys kasvaa, poikkeuksia tulee lisää.

Keikkajako tekee kaksi asiaa:
- **Normaali päivä:** siivoojat kuittaavat keikat puhelimesta (aloitettu, valmis), ja työnjohtaja näkee päivän
  etenemisen yhdestä taulusta soittelematta.
- **Poikkeus:** kun siivooja sairastuu, järjestelmä tekee sijaisjärjestelyistä ehdotuksen, jonka työnjohtaja
  hyväksyy tai hylkää. Lopullinen päätös jää ihmiselle, mutta laskenta ja viestien kirjoittaminen eivät.

## Tärkeimmät valinnat

- **Ehdotus, ei automaattinen muutos.** Sairastumisilmoitus laskee ehdotuksen. Mitään ei muuteta ennen
  hyväksyntää.
- **Perustelut euroina.** Jokainen ehdokas pisteytetään: lisäkilometrit × km-korvaus, lisäajoaika ×
  työtunnin hinta, myöhästyminen (asiakaskokemus) ja bonus, jos siivooja tuntee asiakkaan entuudestaan.
  Kertoimet ovat liiketoiminnan säädettäviä (`DEFAULT_CONFIG`). Ehdotuksessa näkyy heti jokaisen keikan arvo,
  sijaisen oikea lisäkulu (km-korvaus ja ajoaika) ja muiden vaihtoehtojen lisäkulut. Painotukset (myöhästyminen,
  työpäivän pidennys, odotus, tuttuus) erotetaan perusteluissa omaksi ryhmäkseen, koska ne ohjaavat valintaa
  mutta eivät ole yrityksen maksamia kuluja.
- **Kellonaika:** suunnittelija saa nykyhetken syötteenä, eikä ketään lähetetä ennen sitä. Keikka, jota ei
  enää ehditä hoitaa, siirtyy toiselle päivälle. Demossa kello on kiinteä 6.45 (sairastumisilmoituksen hetki), jotta
  skenaario toimii samoin mihin aikaan tahansa demo avataan. Oikeassa käytössä kellona on nykyhetki.
- **Siivoojan päivä on sovittu, ei vapaata aikaa.** Jos sijaiskeikka pidentää siivoojan päivää (ennen ensimmäistä tai
  viimeisen sovitun keikan jälkeen), häneltä kysytään ensin (K/E), eikä asiakkaalle kerrota ennen vahvistusta.
  Pidennys maksaa pisteytyksessä, joten työssä jo olevia suositaan. Demossa Sannan päivä alkaa normaalisti klo 12.30,
  joten 8.00-keikka vaatii hänen suostumuksensa.
- **Ei-vastaus käynnistää uuden laskennan.** Kieltäytynyttä sijaista ei ehdoteta samaan keikkaan uudelleen, ja
  asiakkaan hylkäämän päivän jälkeen haetaan seuraava vapaa aika. Vastaus tallennetaan samalla periaatteella kuin
  hyväksyntä: yhdessä transaktiossa ja vain, jos keikan tila ei ole muuttunut välissä (`respond_visit`).
- **Ei turhia odotusaikoja.** Pisteytys laskee, paljonko keikka lisää tai vähentää siivoojan odotusta keikkojen
  välissä: tyhjän välin täyttäminen on plussaa, uusi odotus miinusta. Työmatka päivän ensimmäiselle keikalle
  tehdään ennen vuoron alkua, joten aamun keikat voi hoitaa sovittuun aikaan.
- **Mikään keikka ei jää jumiin.** Jos uutta aikaa ei löydy viikon sisällä, työnjohtaja voi etsiä uudelleen
  (aikataulut ovat voineet vapautua) tai perua keikan, jolloin asiakkaalle lähtee vahvistus.
- **Kotisiivouksen säännöt:** työvuorot, päällekkäisyydet, allergikkokoti ei saa siivoojaa suoraan
  lemmikkitaloudesta, ja ovisääntö: jos asiakas avaa oven itse ja siivooja on yli 30 min myöhässä,
  avaus varmistetaan.
- **Ahne algoritmi, vaikein ensin.** Keikka, jolle on vähiten mahdollisia sijaisia, jaetaan ensin.
  Näin se ei jää ilman tekijää siksi, että helpompi keikka vei ainoan sopivan siivoojan. Ahne riittää
  päivän mittakaavaan, ja sen valinnat on helppo selittää. Jos keikkoja olisi satoja, seuraava askel olisi
  optimointikirjasto.
- **Siirto toiselle päivälle.** Jos sijaista ei löydy, järjestelmä ehdottaa ensimmäistä vapaata aikaa
  seuraavilta arkipäiviltä ja suosii asiakkaan vakiosiivoojaa.
- **Logiikka erillään kaikesta muusta.** `src/lib/planner/` on puhdasta TypeScriptiä ilman tietokantaa tai
  Reactia. Sen voi testata millisekunneissa ja liittää mihin tahansa järjestelmään.

## Arkkitehtuuri

```
Selain (Next.js 16, React 19)
  ├─ lukee dataa suoraan ──────────────► Supabase Postgres (RLS: rooli rajaa näkyvät rivit)
  └─ muutokset API-reittien kautta ──► Next.js route handlers ─(service role)─┘
                                          └─ src/lib/planner (puhdas TypeScript)
Supabase Realtime ──► siivoojan puhelin ja työnjohdon taulu päivittyvät, kun keikka muuttuu tai
                      sairastuminen tulee (myös webhookin kautta)
```

- **Kirjoitus vain palvelimella, yhdessä transaktiossa.** Hyväksyntä laskee suunnitelman uudelleen tietokannan
  nykytilasta eikä luota selaimen lähettämään dataan. Jos uusi laskelma poikkeaa siitä, jonka työnjohtaja näki,
  mitään ei tallenneta ja näytetään päivitetty ehdotus (HTTP 409). Itse tallennus on SQL-funktio (`apply_plan`),
  joka lukitsee, tarkistaa ettei keikkoja ole muutettu välissä ja kirjoittaa keikat, viestit ja lokin kerralla.
  Kaksi samanaikaista hyväksyntää ei siis voi lähettää viestejä kahteen kertaan.
- **Päivitys ilman sivun latausta.** Supabase Realtime päivittää näkymät heti. Puhelin keskeyttää taustalla
  olevan välilehden ja katkaisee yhteyden, joten näkymä hakee tiedot uudelleen, kun se tulee taas näkyviin tai
  yhteys palaa. Varmuuden vuoksi näkyvä sivu päivittyy myös 15 sekunnin välein, jos esimerkiksi yrityksen
  välityspalvelin estää websocket-yhteyden.
- **Muutos on jäljitettävissä.** Alkuperäinen siivooja, aika ja päivä tallennetaan, ja jokainen muutos
  kirjataan `audit_log`-tauluun.
- **Keikan tila muuttuu vain säännöillä.** Aloitus ja kuittaus tehdään SQL-funktiolla (`set_visit_progress`):
  vain oma keikka, yksi kerrallaan, oikeassa järjestyksessä. Siivoojan tunniste tulee istunnosta, ei pyynnöstä.
- **Sairastuneet eivät ole sijaisia.** Kaikki päivän poissaolot luetaan suunnittelijalle, joten jo sairaaksi
  ilmoitettu (ja tyhjän päivän saanut) siivooja ei voi päätyä toisen sijaiseksi.
- **Esikatselu ei muuta mitään.** "Laske ehdotus" on pelkkä laskelma. Poissaolo kirjataan vasta hyväksyttäessä,
  tai heti, kun ilmoitus tulee rajapinnan kautta. Samalle päivälle kirjataan yksi poissaolo.
- **Suojaus kolmessa kerroksessa:** proxy ohjaa kirjautumattoman pois, sivut ja API tarkistavat roolin, ja
  tietokannan RLS rajaa lopulta näkyvät rivit. Siivooja näkee vain omat keikkansa.
- **Viestit** (`messages.ts`): asiakkaalle hänen valitsemallaan kanavalla, ja sijaiselle sisäänpääsy, allergiat
  ja lemmikit. Jos ovi pitää varmistaa, asiakkaalle lähtee tekstiviesti joka tapauksessa.

### Integraatio: sairastumisilmoitus toisesta järjestelmästä

Ilmoitus voi tulla esimerkiksi tekstiviestipalvelusta tai HR-järjestelmästä:

```bash
curl -X POST https://keikkajako.vercel.app/api/absences \
  -H "content-type: application/json" \
  -H "x-webhook-secret: $WEBHOOK_SECRET" \
  -d '{"cleanerId": "liisa", "source": "sms", "reason": "sairas"}'
```

Vastauksena tulee ehdotus (JSON). Salaisuus verrataan vakioaikaisesti (`timingSafeEqual`).

| Reitti | Oikeus | Tehtävä |
|---|---|---|
| `POST /api/absences` | webhook-salaisuus tai työnjohtaja | kirjaa sairastumisen, palauttaa ehdotuksen |
| `GET /api/plan?cleanerId=&date=` | työnjohtaja | ehdotus ilman muutoksia |
| `POST /api/plan` | työnjohtaja | hyväksyy: laskee uudelleen, vertaa nähtyyn ehdotukseen ja tallentaa |
| `POST /api/visits/progress` | siivooja (oma keikka) | aloittaa tai kuittaa keikan valmiiksi |
| `POST /api/visits/respond` | sijainen (oma keikka) tai työnjohtaja | kirjaa sijaisen tai asiakkaan vastauksen, laskee uuden vaihtoehdon kieltäytyessä |
| `POST /api/visits/move` | työnjohtaja | siirtää keikan toiselle siivoojalle tai ajalle saman päivän sisällä, tarkistaa säännöt uudelleen |
| `POST /api/demo/reset` | työnjohtaja | luo demodatan uudelleen |

## Testaus

- **102 testiä** (`npm test`, Vitest):
  - jokainen sääntö erikseen (työvuoro, päällekkäisyys, myöhästyminen, ovisääntö kumpaankin suuntaan,
    allergia, tuttuusbonus)
  - kokonaisratkaisu (ei tuplavarauksia, vaikein ensin, siirto, vakiosiivoojan suosiminen, useampi sairastuminen
    samana päivänä, siirtoehdotukset eivät mene päällekkäin)
  - viestit ja syötteiden validointi
  - viikkoraportti: viikon rajaus Suomen ajassa, ehdotus lasketaan sairastumispäivälle eikä hyväksymispäivälle,
    jälkikäteen tulleet vastaukset ja CSV-muoto
  - **SQL oikeaa Postgresia vastaan** (PGlite, muistissa): migraatiot ajetaan ja tallennusfunktiot kutsutaan samalla
    datalla kuin palvelin lähettää. Testit varmistavat, että vanhentunut tai toistettu hyväksyntä hylätään
    kokonaan, poissaolo kirjataan kerran ja siivooja näkee vain omat tietonsa. Normaalin työnkulun säännöt:
    vain oma keikka, yksi kerrallaan käynnissä, oikea järjestys (aloitettu, sitten valmis). Jo aloitettua keikkaa
    ei siirretä sijaiselle.
  - **vastausten käsittely päästä päähän:** oikeat palvelinfunktiot (`repo.ts`) ajetaan oikeaa SQL:ää vastaan
    (PGlite). Testit kattavat suostumuksen ja kieltäytymisen, asiakkaan hyväksynnän ja hylkäyksen, sen ettei toinen
    voi vastata sijaisen puolesta, ja sen että kaksinkertainen vastaus hylätään.
  - **käsin siirto:** estävät säännöt (päällekkäisyys, sairaana, ei työvuorossa, allergia, mennyt aika, valmis
    keikka), varoitukset (ajoaika, työvuoron ulkopuolelle) ja viestit. Päästä päähän: estetty siirto ei kirjoita
    mitään, ja jos keikka siirtyi raahauksen aikana, siirto hylätään.
- **Mutaatiotestit:** kun testit menivät heti läpi, tärkeimmät kohdat rikottiin tarkoituksella ("vaikein ensin"
  -järjestys, vanhentuneen hyväksynnän tarkistus, siivoojan RLS-rajaus). Vartioiva testi kaatui joka kerta.
- **Koodikatselmointi:** erillinen katselmoija kävi koko koodin läpi ilman kehityskeskustelun kontekstia.
  Se löysi muun muassa bugin, jossa jo sairaaksi ilmoitettu siivooja ehdotettiin seuraavan sairastuneen
  sijaiseksi. Löydökset korjattiin, ja jokaiselle korjaukselle kirjoitettiin ensin kaatuva testi.
- **Demoskenaarion regressiotesti:** sama tarina toistuu viikonpäivästä riippumatta, eikä demodatassa ole
  päällekkäisiä keikkoja.
- **Oikeudet tuotantotietokantaa vastaan** (`npm run check:rls`): työnjohtaja näkee kaikki noin sata keikkaa,
  Sanna vain omat (noin 12–14, määrä riippuu viikonpäivästä) ja kirjautumaton ei mitään.
- **CI:** GitHub Actions ajaa testit, tyyppitarkistuksen, lintin ja buildin jokaisesta pushista.

## Tekoälyn käyttö

Rakensin demon tekoälyavusteisesti. Tekoäly kirjoitti ensimmäiset versiot, ja minä tarkistin ne ja ohjasin
kehitystä. Esimerkkejä siitä, miten tuotokset tarkistettiin:

- Testit menivät läpi heti ensimmäisellä ajolla, joten tein mutaatiotestin varmistaakseni, että ne testaavat jotain.
- Tekoälyn ensimmäinen "vaikein ensin" -testi ei todistanut mitään, koska sen data ei voinut epäonnistua.
  Data rakennettiin uudelleen.
- Next.js 16:n uusi prerender-tarkistus paljasti, että koodi oli kirjoitettu vanhemman version tavalla.
- "Sanna näkee kaikkien keikat" näytti tietovuodolta. Tietokannan oikeudet todennettiin ensin skriptillä,
  ja juurisyyksi paljastui välilehtien jaettu istunto. Korjauksena tehtiin roolikohtaiset istunnot ja
  lisäsuodatus.

## Keskeneräistä ja rajauksia

- Etäisyys on linnuntie × 1,3 ja keskinopeus 25 km/h. Ei ruuhkia eikä oikeaa reititystä.
- Lounastaukoa ja parisiivouksia ei mallinneta. Keikkaa voi myöhentää, mutta ei aikaistaa.
- Työnjohtaja voi hyväksyä tai hylätä ehdotuksen, mutta ei vielä vaihtaa yksittäistä sijaista vaihtoehtoon.
- Vastaukset kirjataan napeilla (sijainen puhelimesta, asiakkaan vastaus työnjohtajalta). Tekstiviestivastausten
  (K/E) automaattinen vastaanotto puuttuu; se olisi sama rajapinta kuin sairastumisilmoituksessa.
- E2E-testi (Playwright) puuttuu. Selainpolku on testattu käsin.
- Muutoksen perumista käyttöliittymästä ei ole, vaikka alkuperäiset tiedot tallennetaan.
- Käsin siirto toimii saman päivän sisällä. Toiselle päivälle siirretään asiakkaan kanssa sovitusti.
- Käsin siirrossa siivoojan suostumus vahvistetaan työnjohtajan rastilla (esim. puhelun jälkeen). Seuraava askel olisi
  kysyä se siivoojan puhelimesta kuten sijaiskeikoissa; silloin kieltäytymisen pitää palauttaa keikka alkuperäiselle
  paikalleen, mikä vaatii oman tallennuspolun.
- Seuraava askel olisi juurisyyraportti: missä ja milloin sijaisia puuttuu toistuvasti.
- Työsuhteen tyyppiä ei mallinneta. Keikkatyöntekijältä kysyttäisiin aina ennen uutta keikkaa, myös kesken sovitun päivän.

## Käynnistysohje

Tarvitset Node.js 20+:n ja Supabase-projektin (ilmainen taso riittää).

```bash
npm install
cp .env.example .env.local      # täytä Supabase-avaimet (Project Settings → API Keys)
npx supabase login
npx supabase link --project-ref <projektin-ref>
npx supabase db push --remote   # taulut ja oikeudet
npm run seed                    # demodata ja demotunnukset
npm run dev                     # http://localhost:3000
```

Muut komennot: `npm test`, `npm run check:rls` ja `npm run scenario` (tulostaa Liisan skenaarion terminaaliin).

## Rakenne

```
src/lib/planner/     sijaisalgoritmi, viestit ja niiden testit (puhdas TypeScript)
src/lib/demo/        kuvitteellisen datan generointi + skenaarion regressiotesti
src/lib/db/          tietokannan ja domain-tyyppien muunnokset, tietokantatoiminnot
src/lib/report.ts    viikkoraportti tapahtumalokista ja CSV (puhdas TypeScript)
src/lib/supabase/    Supabase-clientit (selain, käyttäjä palvelimella, admin) ja roolikohtaiset istunnot
src/app/             näkymät (/login, / työnjohtaja, /siivooja) ja API-reitit
supabase/migrations/ taulut, constraintit ja RLS-politiikat
```
