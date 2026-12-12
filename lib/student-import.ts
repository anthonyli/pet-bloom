export interface ImportRow { name: string; studentNo: string; ambiguous: boolean; invalid: boolean }

// 先处理显式分隔符；没有列分隔符时只把末尾含数字的标记当作学号
export function parseStudentList(value: string): ImportRow[] {
  return value.split(/\r?\n/).filter(line => line.trim()).map(parseStudentRow)
}

function splitColumns(line: string, delimiter: RegExp) {
  const columns: string[] = []
  let part = '', quoted = false, closed = false, hasTab = false
  for (let index = 0; index < line.length; index++) {
    const character = line[index]
    if (quoted && character === '"') {
      if (line[index + 1] === '"') {
        part += '"'
        index++
      } else {
        quoted = false
        closed = true
      }
    } else if (!quoted && delimiter.test(character)) {
      if (character === '\t') hasTab = true
      columns.push(part.trim())
      part = ''
      closed = false
    } else if (closed && character.trim()) {
      return { columns, hasTab, invalid: true }
    } else if (!quoted && character === '"' && !part.trim()) {
      quoted = true
    } else {
      part += character
    }
  }
  columns.push(part.trim())
  return { columns, hasTab, invalid: quoted || columns.length > 2 }
}

export function parseStudentRow(raw: string): ImportRow {
  // Tab 是列分隔符，不能在识别列之前修剪掉。
  const line = raw.includes('\t') ? raw : raw.trim()
  if (/[,，;；\t]/.test(line)) {
    const fields = splitColumns(line, /[,，;；\t]/)
    const { columns, invalid } = fields.hasTab || (fields.invalid && line.includes('\t'))
      ? splitColumns(line, /\t/) : fields
    const [name = '', studentNo = ''] = columns
    return { name, studentNo, ambiguous: false, invalid: invalid || !name || name.length > 80 || studentNo.length > 30 }
  }
  const tokens = line.split(/\s+/)
  const last = tokens.at(-1)!
  const hasNumber = tokens.length > 1 && /^(?=.*\d)[a-zA-Z0-9._-]+$/.test(last)
  const name = hasNumber ? tokens.slice(0, -1).join(' ') : line
  const studentNo = hasNumber ? last : ''
  return { name, studentNo, ambiguous: tokens.length > 1 && !hasNumber, invalid: !name || name.length > 80 || studentNo.length > 30 }
}
