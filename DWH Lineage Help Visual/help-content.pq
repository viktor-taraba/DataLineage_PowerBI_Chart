// DWH Lineage — Довідка: таблиця вмісту для полів візуалу «Ключ», «Частина», «Зображення», «Текст».
// Power BI Desktop → Отримати дані → Пустий запит → Розширений редактор → вставити цей скрипт.
// Змініть два шляхи нижче. Назвіть запит, наприклад, HelpContent, і завантажте його в модель.
let
    // Папка зі скріншотами. Назва файлу = ключ ілюстрації: impact.png, writes.png, myteam.png.
    ImagesFolder = "C:\DWH\Lineage-Help\images",
    // Шаблон текстів DWH-Lineage-Help-texts.xlsx. Якщо тексти не потрібні — залиште порожній рядок "".
    TextsFile = "C:\DWH\Lineage-Help\DWH-Lineage-Help-texts.xlsx",
    // Power BI обрізає довгі текстові значення, тому зображення ріжуться на частини. Візуал склеює їх сам.
    ChunkSize = 30000,

    // ---------- зображення ----------
    Files = if ImagesFolder = "" then #table({"Name", "Extension", "Content"}, {}) else Folder.Files(ImagesFolder),
    Pictures = Table.SelectRows(Files, each List.Contains({".png", ".jpg", ".jpeg", ".gif", ".svg"}, Text.Lower([Extension]))),
    WithB64 = Table.AddColumn(Pictures, "B64", each Binary.ToText([Content], BinaryEncoding.Base64), type text),
    WithKey = Table.AddColumn(WithB64, "Ключ",
        each Text.Lower(Text.BeforeDelimiter([Name], ".", {0, RelativePosition.FromEnd})), type text),
    WithParts = Table.AddColumn(WithKey, "Parts", each
        let
            b64 = [B64],
            n = Number.RoundUp(Text.Length(b64) / ChunkSize)
        in
            List.Transform({0 .. n - 1}, (i) => [Частина = i, Зображення = Text.Middle(b64, i * ChunkSize, ChunkSize)])),
    ImageRows = Table.ExpandRecordColumn(
        Table.ExpandListColumn(Table.SelectColumns(WithParts, {"Ключ", "Parts"}), "Parts"),
        "Parts", {"Частина", "Зображення"}),

    // ---------- тексти ----------
    TextsSheet = if TextsFile = "" then #table({"Ключ", "Ваш текст"}, {}) else
        let
            Book = Excel.Workbook(File.Contents(TextsFile), true),
            Sheet = Book{[Item = "Тексти", Kind = "Sheet"]}[Data]
        in
            Sheet,
    TextsFilled = Table.SelectRows(TextsSheet, each [Ключ] <> null and [Ваш текст] <> null
        and Text.Trim(Text.From([Ваш текст])) <> ""),
    TextRows = Table.AddColumn(
        Table.RenameColumns(
            Table.TransformColumns(Table.SelectColumns(TextsFilled, {"Ключ", "Ваш текст"}),
                {{"Ключ", each Text.Lower(Text.Trim(Text.From(_))), type text}, {"Ваш текст", each Text.From(_), type text}}),
            {{"Ваш текст", "Текст"}}),
        "Частина", each 0, Int64.Type),

    // ---------- разом ----------
    Combined = Table.Combine({ImageRows, TextRows}),
    Result = Table.TransformColumnTypes(
        Table.SelectColumns(Combined, {"Ключ", "Частина", "Зображення", "Текст"}, MissingField.UseNull),
        {{"Ключ", type text}, {"Частина", Int64.Type}, {"Зображення", type text}, {"Текст", type text}})
in
    Result
