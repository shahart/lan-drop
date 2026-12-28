(() => {
  "use strict";

  const params = new URLSearchParams(location.search);
  const forced = (params.get("lang") || "").toLowerCase().split("-")[0];
  const browserLanguages = navigator.languages?.length ? navigator.languages : [navigator.language || "en"];
  const language = forced === "he" || forced === "en"
    ? forced
    : browserLanguages.some(value => /^he(?:-|$)/i.test(value)) ? "he" : "en";

  document.documentElement.lang = language;
  document.documentElement.dir = language === "he" ? "rtl" : "ltr";

  const translations = {
    "Local network file transfer": "העברת קבצים ברשת המקומית",
    "Connect with an invite": "התחברות באמצעות הזמנה",
    "Create invite": "יצירת הזמנה",
    "Join with code": "הצטרפות באמצעות קוד",
    "Invite code": "קוד הזמנה",
    "Join room": "הצטרפות לחדר",
    "Room ready.": "החדר מוכן.",
    "Invite link": "קישור להזמנה",
    "Copy code": "העתקת קוד",
    "Copy invite link": "העתקת קישור",
    "Share invite": "שיתוף הזמנה",
    "Leave room": "יציאה מהחדר",
    "Paste invite code": "הדבקת קוד הזמנה",
    "1. Nearby devices": "1. מכשירים בקרבת מקום",
    "Your device name": "שם המכשיר שלך",
    "Looking for other devices…": "מחפש מכשירים נוספים…",
    "Connecting to the LAN Drop server…": "מתחבר לשרת LAN Drop…",
    "Open LAN Drop on another device connected to the same Wi-Fi, then select it here. Use Remove to kick an unwanted session off this server.": "פתחו את LAN Drop במכשיר נוסף המחובר לאותה רשת Wi-Fi ובחרו אותו כאן. אפשר להשתמש בכפתור הסרה כדי לנתק מכשיר מהשרת.",
    "2. Send files": "2. שליחת קבצים",
    "Disconnected": "מנותק",
    "Drop files here or choose files": "גררו קבצים לכאן או בחרו קבצים",
    "Files go directly to the connected device over an encrypted WebRTC connection.": "הקבצים מועברים ישירות למכשיר המחובר באמצעות חיבור WebRTC מוצפן.",
    "Choose files": "בחירת קבצים",
    "Waiting for the data channel to open.": "ממתין לפתיחת ערוץ הנתונים.",
    "Waiting for a connection.": "ממתין לחיבור.",
    "Incoming file": "קובץ נכנס",
    "Accept file": "אישור קבלת הקובץ",
    "Reject": "דחייה",
    "Received file ready to export": "הקובץ שהתקבל מוכן לשמירה",
    "These files are temporarily stored in this browser. Save or share them before clearing site data.": "הקבצים נשמרים זמנית בדפדפן. שמרו או שתפו אותם לפני מחיקת נתוני האתר.",
    "About": "אודות",
    "No analytics in local mode. Keep the LAN Drop server running and both pages open during transfer.": "במצב מקומי לא נאספים נתוני שימוש. השאירו את שרת LAN Drop פועל ואת שני הדפים פתוחים במהלך ההעברה.",
    "Direct file transfer; signaling via Cloudflare": "העברת קבצים ישירה; איתות דרך Cloudflare",
    "Create an invite or join with a code to discover the other device.": "צרו הזמנה או הצטרפו באמצעות קוד כדי לאתר את המכשיר השני.",
    "Invite copied.": "הקישור להזמנה הועתק.",
    "Invite code copied.": "קוד ההזמנה הועתק.",
    "Select and copy the invite code above.": "סמנו והעתיקו את קוד ההזמנה שמופיע למעלה.",
    "Join my LAN Drop room": "הצטרפו לחדר LAN Drop שלי",
    "Connect": "התחברות",
    "Remove": "הסרה",
    "Save / Share": "שמירה / שיתוף",
    "Received file": "קובץ שהתקבל",
    "Sample preview": "תצוגה מקדימה לדוגמה",
    "Local-network file transfer · No cloud service": "העברת קבצים ברשת המקומית · ללא שירות ענן",
    "UI preview · v0.9.1": "תצוגה מקדימה · v0.9.1",
    "Static preview only — this page does not transfer files.": "תצוגה מקדימה בלבד — דף זה אינו מעביר קבצים.",
    "The controls are illustrative and the devices below are sample examples. To discover real devices and send files, run the Node.js server from this repository and open its LAN address on each device.": "הכפתורים והמכשירים המוצגים הם להמחשה בלבד. כדי לאתר מכשירים אמיתיים ולשלוח קבצים, הפעילו את שרת Node.js מהמאגר ופתחו את כתובת הרשת המקומית שלו בכל מכשיר.",
    "2 sample devices": "2 מכשירים לדוגמה",
    "Sample device · Last seen just now": "מכשיר לדוגמה · נראה לאחרונה עכשיו",
    "Sample device · Last seen 3s ago": "מכשיר לדוגמה · נראה לאחרונה לפני 3 שניות",
    "Preview state: not connected to a LAN Drop server.": "מצב תצוגה מקדימה: אין חיבור לשרת LAN Drop.",
    "In the working app, devices that contact the same LAN Drop host appear here. Select a device to establish a direct browser-to-browser connection.": "באפליקציה הפעילה, מכשירים שמתחברים לאותו שרת LAN Drop יופיעו כאן. בחרו מכשיר כדי ליצור חיבור ישיר בין הדפדפנים.",
    "Choose files to send": "בחירת קבצים לשליחה",
    "Files travel directly to the connected browser over an encrypted WebRTC DataChannel.": "הקבצים מועברים ישירות לדפדפן המחובר באמצעות ערוץ נתונים מוצפן של WebRTC.",
    "＋ Choose files": "＋ בחירת קבצים",
    "Sample controls are disabled on this preview.": "הכפתורים מושבתים בתצוגה המקדימה.",
    "Preview transfer status: sending sample-video.mp4.": "מצב העברה לדוגמה: נשלח sample-video.mp4.",
    "The Node.js host handles device discovery and WebRTC signaling only. Once connected, the browsers send file bytes directly over the WebRTC DataChannel. Large-file receiving uses disk-backed streaming where the browser exposes it; trusted HTTPS enables this across Windows, Android, macOS and iOS. Progress includes throughput and ETA.": "שרת Node.js מטפל באיתור מכשירים ובהעברת פרטי החיבור בלבד. לאחר החיבור, הדפדפנים מעבירים את תוכן הקבצים ישירות באמצעות WebRTC. קבלת קבצים גדולים משתמשת בהזרמה לדיסק כאשר הדפדפן תומך בכך. ההתקדמות מציגה מהירות וזמן משוער.",
    "To run the functional app: install Node.js 18+, run npm start in the repository, then open http://localhost:3000 on the host and http://<host-LAN-IP>:3000 on the other devices. See the repository README for details and network limitations.": "להפעלת האפליקציה: התקינו Node.js 18 ומעלה, הריצו npm start במאגר, ואז פתחו http://localhost:3000 במחשב המארח ואת כתובת ה-LAN שלו במכשירים האחרים. פרטים ומגבלות רשת מופיעים בקובץ README.",
    "Peer connected.": "המכשיר השני התחבר.",
    "Connecting…": "מתחבר…",
    "Connection interrupted. Waiting for the network to recover": "החיבור נותק. ממתין לחזרת הרשת",
    "Connect to another device first.": "יש להתחבר למכשיר אחר תחילה.",
    "Incoming file rejected.": "הקובץ הנכנס נדחה.",
    "Receiver confirmed receipt.": "המכשיר המקבל אישר את קבלת הקובץ.",
    "Device notifications enabled.": "התראות המכשיר הופעלו.",
    "This tab is in the background. Keep both devices awake until the transfer finishes.": "הכרטיסייה פועלת ברקע. השאירו את שני המכשירים פעילים עד לסיום ההעברה.",
    "LAN Drop sends files directly between the two browsers using WebRTC. The data channel is encrypted by WebRTC (DTLS). The local server only helps devices find each other and exchange connection details; it does not receive file contents. Devices visible here are on the same LAN Drop server, but this is not identity verification.": "LAN Drop מעבירה קבצים ישירות בין שני הדפדפנים באמצעות WebRTC. ערוץ הנתונים מוצפן באמצעות DTLS. השרת המקומי מסייע למכשירים למצוא זה את זה ולהחליף פרטי חיבור בלבד; הוא אינו מקבל את תוכן הקבצים. המכשירים שמופיעים כאן מחוברים לאותו שרת LAN Drop, אך אין בכך אימות זהות.",
    "Files travel directly between browsers over an encrypted WebRTC DataChannel. Cloudflare hosts the app and relays invite-room signaling only; file contents are not sent to Cloudflare. Invite codes grant access to a two-device room and are not identity verification.": "הקבצים מועברים ישירות בין הדפדפנים בערוץ נתונים מוצפן של WebRTC. Cloudflare מארחת את האפליקציה ומעבירה רק איתותים לחדר ההזמנה; תוכן הקבצים אינו נשלח אליה. קודי הזמנה מעניקים גישה לחדר של שני מכשירים ואינם מהווים אימות זהות.",
    "File contents travel directly between browsers and are not sent to Google. Keep both pages open during transfer.": "תוכן הקבצים מועבר ישירות בין הדפדפנים ואינו נשלח ל-Google. השאירו את שני הדפים פתוחים במהלך ההעברה.",
    "Keep both pages open during transfer. Internet access is needed for the hosted page and signaling; WebRTC file traffic travels directly when the network allows it.": "השאירו את שני הדפים פתוחים במהלך ההעברה. נדרשת גישה לאינטרנט עבור הדף המתארח והאיתות; תעבורת הקבצים של WebRTC עוברת ישירות כאשר הרשת מאפשרת זאת."
  };

  const prefixes = [
    ["Transfer failed: ", "העברה נכשלה: "],
    ["Could not create room: ", "לא ניתן ליצור חדר: "],
    ["Could not join room: ", "לא ניתן להצטרף לחדר: "],
    ["Could not reject file: ", "לא ניתן לדחות את הקובץ: "],
    ["Could not share invite: ", "לא ניתן לשתף את ההזמנה: "],
    ["File selected, but the data channel is no longer open. ", "הקובץ נבחר, אך ערוץ הנתונים כבר אינו פתוח. "],
    ["Transfer complete: ", "ההעברה הושלמה: "],
    ["Transfer starting: ", "ההעברה מתחילה: "],
    ["Transfer paused at ", "ההעברה הושהתה בנקודה "],
    ["Resume unavailable: ", "לא ניתן להמשיך את ההעברה: "],
    ["Incoming: ", "קובץ נכנס: "],
    ["Last seen ", "נראה לאחרונה "]
  ];

  function translate(value) {
    if (language !== "he" || typeof value !== "string") return value;
    if (translations[value]) return translations[value];
    for (const [english, hebrew] of prefixes) {
      if (value.startsWith(english)) return hebrew + value.slice(english.length);
    }
    return value;
  }

  window.LAN_DROP_T = translate;
  if (language !== "he") return;

  function translateTextNode(node) {
    const original = node.nodeValue;
    const trimmed = original.trim();
    if (!trimmed) return;
    const translated = translate(trimmed);
    if (translated !== trimmed) {
      const start = original.indexOf(trimmed);
      node.nodeValue = original.slice(0, start) + translated + original.slice(start + trimmed.length);
    }
  }

  function translateElement(element) {
    if (element.nodeType === Node.TEXT_NODE) {
      translateTextNode(element);
      return;
    }
    if (element.nodeType !== Node.ELEMENT_NODE) return;
    const elements = [element, ...element.querySelectorAll("*")];
    for (const current of elements) {
      for (const attribute of ["placeholder", "aria-label", "title"]) {
        const value = current.getAttribute(attribute);
        if (value) {
          const translated = translate(value);
          if (translated !== value) current.setAttribute(attribute, translated);
        }
      }
    }
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) translateTextNode(node);
  }

  translateElement(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "characterData") translateTextNode(record.target);
      for (const node of record.addedNodes || []) translateElement(node);
      if (record.type === "attributes") translateElement(record.target);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title"] });
})();
