function newSheet(name = '工作表 1', columns = ['内容', '备注'], data = [['', '']]) {
    return { id: crypto.randomUUID(), name, columns: columns.map((title) => ({ title, width: 180 })), data, style: {}, mergeCells: {}, readOnlyCells: [] };
}
module.exports = { newSheet };
