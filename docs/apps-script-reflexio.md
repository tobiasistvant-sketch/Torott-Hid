# A tanári reflexiófogadó frissítése

A játék az anonim munkamenet-azonosítót, az R1–R5 befejezést, a három választ, az esetleges szöveges értékelést, a döntési útvonalat és a verziót küldi. A táblázatban a fogadó rögzíti az időpontot.

A jelenlegi fogadó mellé szerveroldali duplikációszűrés szükséges. A böngésző megakadályozza a párhuzamos újraküldést, de egy táblázatba írt sor visszaigazolása hálózati hiba miatt elveszhet. Az alábbi fogadó azonos munkamenet esetén az első mentést tartja meg, és azonos adatokkal megismételt kérésre ugyanazt a sikerjelzést adja.

## Beállítás a tanári Apps Script-projektben

1. A **Projektbeállítások → Szkripttulajdonságok** részben add meg a `SPREADSHEET_ID` értékét a Google-táblázat URL-jében szereplő azonosítóval, valamint a `REFLECTION_SHEET` értékét a cél munkalap pontos nevével. A táblázat hozzáférését továbbra is a Google Drive-ban kezeld.
2. A kódban a `HEADERS` jobb oldalán add meg a meglévő fejléc neveit, ha eltérnek a példától. A meglévő munkalap első sorában mind a kilenc névnek pontosan egyszer kell szerepelnie, tetszőleges sorrendben. Üres munkalapon a kód létrehozza a példában szereplő fejlécet. Mielőtt a meglévő adatgyűjtőre váltasz, próbáld ki külön tesztmunkalapon és külön webalkalmazás-telepítésben.
3. Illeszd be a kódot a jelenlegi `doPost` helyére. A `doGet` a telepítés elérhetőségét jelző válasz. Ha a projektben a `doGet` más feladatot lát el, hagyd meg a meglévő függvényt.
4. A **Deploy → Manage deployments** felületen szerkeszd a játékhoz tartozó meglévő telepítést, és válassz új verziót. A futtató a telepítő fiók legyen, a hozzáférés pedig **Anyone**. A meglévő telepítés frissítésével a játékban szereplő `/exec` URL megmarad. Az anonim hozzáférés lehetőségét a Google Workspace rendszergazdája korlátozhatja. [Google Apps Script webalkalmazások](https://developers.google.com/apps-script/guides/web)

```javascript
const HEADERS = Object.freeze({
  timestamp: 'timestamp',
  sessionId: 'sessionId',
  ending: 'ending',
  reflection1: 'reflection1',
  reflection2: 'reflection2',
  reflection3: 'reflection3',
  rating: 'rating',
  decisionPath: 'decisionPath',
  version: 'version'
});
const ANSWER_FIELDS = ['reflection1', 'reflection2', 'reflection3'];
const RATINGS = ['', 'egyáltalán nem', 'kicsit', 'közepesen', 'nagyon', 'kiemelkedően'];

function doGet() {
  return json({ receiver: 'torott-hid' });
}

function doPost(event) {
  try {
    const data = readSubmission(event);
    if (!data) return result(false);

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return result(false);
    try {
      const settings = PropertiesService.getScriptProperties();
      const spreadsheetId = settings.getProperty('SPREADSHEET_ID');
      const sheetName = settings.getProperty('REFLECTION_SHEET');
      if (!spreadsheetId || !sheetName) throw new Error('Missing sheet configuration');
      const sheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName(sheetName);
      if (!sheet) throw new Error('Missing sheet');
      const columns = readColumns(sheet);
      const lastRow = sheet.getLastRow();
      const width = sheet.getLastColumn();
      const existing = lastRow < 2 ? null : sheet.getRange(2, columns.sessionId + 1, lastRow - 1, 1)
        .createTextFinder(data.sessionId).matchEntireCell(true).matchCase(true).findNext();

      if (existing) {
        const saved = sheet.getRange(existing.getRow(), 1, 1, width).getDisplayValues()[0];
        return result(Object.keys(data).every(field => saved[columns[field]] === data[field]));
      }

      const row = Array(width).fill('');
      row[columns.timestamp] = new Date();
      for (const [field, value] of Object.entries(data)) {
        // A vezető aposztróf a Sheetsben szövegként tárolja az értéket.
        row[columns[field]] = value === '' ? '' : "'" + value;
      }
      sheet.getRange(lastRow + 1, 1, 1, width).setValues([row]);
      SpreadsheetApp.flush();
      return result(true);
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('A Torott-Hid reflexiofogado nem tudta feldolgozni a kerest.');
    return result(false);
  }
}

function readSubmission(event) {
  const body = event && event.postData && event.postData.contents;
  if (typeof body !== 'string' || body.length > 50000) return null;
  const data = JSON.parse(body);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

  const { sessionId, ending, decisionPath, version } = data;
  const rating = data.rating == null ? '' : data.rating;
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId) ||
      typeof ending !== 'string' || !/^R[1-5]$/.test(ending) ||
      typeof decisionPath !== 'string' || !decisionPath.trim() || decisionPath.length > 200 ||
      typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
      !RATINGS.includes(rating)) return null;

  const submission = { sessionId, ending, rating, decisionPath, version };
  for (const field of ANSWER_FIELDS) {
    const answer = data[field];
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 2000) return null;
    submission[field] = answer.trim();
  }
  return submission;
}

function readColumns(sheet) {
  const fields = Object.keys(HEADERS);
  const names = Object.values(HEADERS);
  if (new Set(names).size !== names.length) throw new Error('Repeated header configuration');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, names.length).setValues([names]);
    SpreadsheetApp.flush();
  }
  const header = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), names.length)).getDisplayValues()[0];
  return Object.fromEntries(fields.map(field => {
    const name = HEADERS[field];
    const column = header.indexOf(name);
    if (column < 0 || column !== header.lastIndexOf(name)) throw new Error('Missing or repeated header');
    return [field, column];
  }));
}

function result(success) {
  return json({
    success,
    message: success ? 'A reflexió sikeresen megérkezett.' : 'A beküldés sikertelen.'
  });
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
```

## Ellenőrzés böngészőből

A GitHub Pages oldalról a kérés JSON-törzset és `text/plain;charset=UTF-8` tartalomtípust használ. Ez a kérésforma alapesetben elkerüli az előzetes `OPTIONS` kérést. A Google Content Service a választ átirányíthatja a `script.googleusercontent.com` címre. A böngészőnek az átirányítást és a végső JSON-választ is el kell tudnia olvasni a Pages originről. [Google Apps Script Content Service](https://developers.google.com/apps-script/guides/content)

- Külön teszttelepítésen és tesztmunkalapon próbáld ki kijelentkezett böngészőből, a Pages originről indítva. Használj `TESZT` jelölésű válaszokat. Az éles tudományos adatgyűjtés munkalapjára ilyen próba során ne kerüljön adat.
- Ellenőrizd, hogy a sikeres JSON-válaszhoz egy sor és szerveroldali időbélyeg tartozik, az azonos kérés újraküldése után pedig továbbra is egy sor látszik. Üres kötelező mezővel a válasz `success:false`, és változatlan marad a sorok száma.
- Ha a böngésző bejelentkezési oldalra kerül, ellenőrizd a telepítés hozzáférését. Ha anonim elérés mellett a böngésző CORS-hibát jelez, ellenőrizd a Network panelen az átirányításokat és a válaszfejléceket. A Content Service `TextOutput` felületén nincs beállítható CORS-fejléc. Ilyen esetben a Pages oldalnak egy külön HTTPS-fogadót kell hívnia, amely engedélyezi a Pages origint, ellenőrzi az Apps Script válaszát és olvasható JSON-visszaigazolást továbbít. [TextOutput API](https://developers.google.com/apps-script/reference/content/text-output)

Az elveszett válasz esetén az újrapróbálás ugyanazzal a munkamenet-azonosítóval és adatokkal történjen. Azonos azonosítóval, de eltérő válaszokkal a fogadó hibát jelez, és az első sor adatai maradnak érvényben.
