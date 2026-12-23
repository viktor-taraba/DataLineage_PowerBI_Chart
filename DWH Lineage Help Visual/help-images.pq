// DWH Lineage — Довідка: ваші скріншоти замість вбудованих прикладів (необов'язково).
// Без цього запиту довідка працює повністю: усі тексти й приклади вбудовано у візуал.
//
// Power BI Desktop → Отримати дані → Пустий запит → Розширений редактор → вставити цей скрипт.
// Змініть шлях до папки нижче, назвіть запит, наприклад, HelpImages, і завантажте його в модель.
// Потім перетягніть у візуал довідки поля «Ключ», «Частина», «Зображення».
let
    // Папка зі скріншотами. Назва файлу = ключ розділу: impact.png, writes.png, list.png…
    ImagesFolder = "C:\DWH\Lineage-Help\images",
    // Power BI обрізає дуже довгі текстові значення, тому зображення ріжуться на частини. Візуал склеює їх сам.
    ChunkSize = 30000,

    Files = Folder.Files(ImagesFolder),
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
    Expanded = Table.ExpandRecordColumn(
        Table.ExpandListColumn(Table.SelectColumns(WithParts, {"Ключ", "Parts"}), "Parts"),
        "Parts", {"Частина", "Зображення"}),
    Result = Table.TransformColumnTypes(Expanded,
        {{"Ключ", type text}, {"Частина", Int64.Type}, {"Зображення", type text}})
in
    Result
