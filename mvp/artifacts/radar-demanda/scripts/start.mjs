import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(cwd, "../..");
if (!process.env.PORT) throw new Error("PORT es obligatorio");
const python = path.join(root, ".pythonlibs/bin/python");

// Si quedó encendida una copia anterior (p. ej. arrancada desde la Shell), la apagamos para liberar el puerto
// y que el Run no falle con "address already in use". En Windows pkill no existe y simplemente se ignora.
if (process.platform !== "win32") {
  for (const patron of ["radar.main:app", "artifacts/api-server/run.py"]) {
    spawnSync("pkill", ["-f", patron], { stdio: "ignore" });
  }
  spawnSync("sleep", ["1"], { stdio: "ignore" });
}

// El Run compila primero y luego inicia un solo proceso uvicorn.
if (!process.argv.includes("--no-build")) {
  const build = spawnSync("pnpm", ["run", "build"], { cwd, stdio: "inherit", env: process.env });
  if (build.status !== 0) process.exit(build.status ?? 1);
}
const child = spawn(python, ["-m", "uvicorn", "radar.main:app", "--app-dir",
  path.join(root, "artifacts/api-server"), "--host", "0.0.0.0",
  "--port", process.env.PORT], { cwd: root, stdio: "inherit", env: process.env });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("error", (error) => { console.error(error); process.exit(1); });
child.on("exit", (code) => process.exit(code ?? 0));
