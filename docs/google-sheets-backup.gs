/**
 * سوبيرات فؤاد الواعر — Google Sheets Automatic Backup Webhook
 *
 * طريقة التثبيت (Install Steps):
 * 1. افتح جدول بيانات جديد في Google Sheets.
 * 2. من القائمة العلوية اختر: Extensions (الإضافات) -> Apps Script.
 * 3. الصق هذا الكود بالكامل واضغط حفظ (Save).
 * 4. اضغط Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. انسخ رابط الـ Web App وضعه في إعدادات النسخ الاحتياطي داخل التطبيق (settings/backup).
 */

var TAB_CONFIG = {
  CREDIT_DEBT: {
    sheetName: 'الكريدي',
    headers: ['التاريخ', 'نوع العملية', 'العامل', 'الزبون', 'المبلغ (دج)', 'الرصيد المتبقي (دج)', 'ملاحظات'],
  },
  CREDIT_PAYMENT: {
    sheetName: 'الكريدي',
    headers: ['التاريخ', 'نوع العملية', 'العامل', 'الزبون', 'المبلغ (دج)', 'الرصيد المتبقي (دج)', 'ملاحظات'],
  },
  SUPPLIER_INVOICE: {
    sheetName: 'الموردين',
    headers: ['التاريخ', 'نوع العملية', 'العامل', 'المورد', 'المبلغ الإجمالي (دج)', 'الباقي للمورد (دج)', 'ملاحظات'],
  },
  EXPENSE: {
    sheetName: 'المصاريف',
    headers: ['التاريخ', 'نوع العملية', 'العامل', 'الفئة', 'المبلغ (دج)', 'المتبقي (دج)', 'ملاحظات'],
  },
  SHIFT_CLOSING: {
    sheetName: 'إغلاق_الكيسة',
    headers: ['التاريخ', 'نوع العملية', 'العامل', 'البيان', 'النقد في الصندوق (دج)', 'صافي المناوبة (دج)', 'ملاحظات'],
  },
};

function getOrCreateSheet_(spreadsheet, sheetName, headers) {
  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
    sheet.setRightToLeft(true);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#059669').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    var type = String(data.type || 'EXPENSE').toUpperCase();
    var config = TAB_CONFIG[type] || TAB_CONFIG.EXPENSE;

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getOrCreateSheet_(ss, config.sheetName, config.headers);

    sheet.appendRow([
      data.date || new Date().toISOString(),
      type,
      data.staffName || '',
      data.title || '',
      Number(data.amount) || 0,
      Number(data.remaining) || 0,
      data.note || '',
    ]);

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, sheet: config.sheetName })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
