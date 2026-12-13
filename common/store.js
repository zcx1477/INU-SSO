// 아주 단순한 JSON 파일 저장소 (data/*.json)
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');

function load(name, fallback) {
  const file = path.join(DIR, `${name}.json`);
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function save(name, data) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${name}.json`), JSON.stringify(data, null, 2));
}

module.exports = { load, save };
