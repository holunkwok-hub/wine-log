import { hashPassword } from "../lib/auth.js";

const username = String(process.argv[2] || process.env.WINE_USERNAME || "").trim();
if (!username) {
  console.error("用法: node scripts/hash-password.js <帳號>");
  console.error("密碼放喺 WINE_PASSWORD，或者喺終端機提示度輸入（唔會顯示）。");
  process.exit(1);
}

let password = process.env.WINE_PASSWORD || "";
if (!password) {
  try {
    password = await promptHidden("密碼: ");
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
if (!password) {
  console.error("密碼唔可以留空");
  process.exit(1);
}

const entry = {
  username,
  passwordHash: hashPassword(password),
  displayName: username,
};

console.log("\n把下面呢個 object 加進 Vercel 的 AUTH_USERS JSON 陣列：\n");
console.log(JSON.stringify(entry));

function promptHidden(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error("請設定 WINE_PASSWORD，或者喺終端機執行呢個指令。"));
      return;
    }
    process.stdout.write(label);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      if (chunk === "\n" || chunk === "\r" || chunk === "\u0004") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(value);
        return;
      }
      if (chunk === "\u0003") {
        process.stdout.write("\n");
        process.exit(1);
      }
      if (chunk === "\u007f") {
        value = value.slice(0, -1);
        return;
      }
      value += chunk;
    };
    stdin.on("data", onData);
  });
}
