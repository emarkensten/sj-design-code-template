#!/usr/bin/env node
// Publicerar prototypen: kontrollerar koden, sparar (commit), laddar upp till
// GitHub (push) och väntar in Vercel. Skriver ut länken att dela.
//
//   npm run ship
//   npm run ship -- "Lägg till betalsidan"      eget meddelande för sparpunkten
//   npm run ship -- --no-check                  hoppa över typkontrollen och kontrollen av bygget
//   npm run ship -- --template                  bara för mallens förvaltare: publicera mallen själv
//
// Första gången skapas ett privat repo på ditt github.com-konto och ett
// projekt på Vercel.
// Står du på en branch som börjar med variant- eller preview- blir det en
// förhandsvisning med egen länk. Andra brancher laddas upp men byggs inte på Vercel.

import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { checkShare, printShare } from "./lib/share-check.mjs";
import { TEMPLATE_REPO, cleanGhEnv, exec, linkedProject, repoSlug, run, say, step, vercel } from "./lib/util.mjs";

const argv = process.argv.slice(2);
const message = argv.find((a) => !a.startsWith("--")) ?? "Uppdatera prototypen";
const env = cleanGhEnv();
const gh = (args, opts) => run("gh", args, { env, ...opts });

// 1. Kontroll ------------------------------------------------------------------
if (!argv.includes("--no-check")) {
  step("Kontrollerar koden");
  if (!exec("npx", ["tsc", "-b", "--noEmit"])) {
    say("\nKoden har fel (se ovan). Rätta dem först, annars misslyckas bygget på Vercel.");
    process.exit(1);
  }
  say("Inga fel.");

  const share = existsSync("delning.json") ? JSON.parse(readFileSync("delning.json", "utf8")) : {};
  if (!share.name || share.name === "SJ prototyp")
    say("Obs: delning.json har fortfarande mallens namn, och det syns när länken delas. Byt namn och beskrivning och kör npm run delning.");

  step("Kontrollerar den byggda sidan");
  if (!exec("node", ["scripts/smoke.mjs"])) {
    say("\nPublicerar inte: den byggda sidan skulle bli tom eller trasig på Vercel.");
    process.exit(1);
  }
}

// 2. Spara ---------------------------------------------------------------------
step("Sparar");
// Mallens README säger åt kodagenter att installera mallen. I en prototyp ska den
// beskriva prototypen, så byt till stommen första gången (instruktionerna finns i docs/mall.md).
if (!argv.includes("--template") && existsSync("docs/README-prototyp.md") &&
    existsSync("README.md") && readFileSync("README.md", "utf8").startsWith("# SJ-prototypmall")) {
  copyFileSync("docs/README-prototyp.md", "README.md");
  say("Bytte README mot en stomme för prototypen. Be Claude fylla i den.");
}
if (!run("git", ["rev-parse", "--is-inside-work-tree"])) exec("git", ["init", "-q", "-b", "main"]);
exec("git", ["add", "-A"]);
const staged = run("git", ["diff", "--cached", "--name-only"]);
if (staged) {
  exec("git", ["commit", "-q", "-m", message]);
  say(`Sparpunkt: ${message}`);
} else {
  say("Inga nya ändringar att spara.");
}
const branch = run("git", ["branch", "--show-current"]) || "main";
let sha = run("git", ["rev-parse", "HEAD"]);

// 3. GitHub --------------------------------------------------------------------
step("Laddar upp till GitHub");
let slug = repoSlug();
// En prototyp som klonats direkt från mallen pekar på mallens repo. Publicera aldrig dit.
if (slug === TEMPLATE_REPO && !argv.includes("--template")) {
  say(`Prototypen pekar på mallens repo (${slug}). Skapar ett eget repo i stället.`);
  exec("git", ["remote", "remove", "origin"]);
  slug = null;
}
if (!gh(["auth", "status", "--hostname", "github.com"])) {
  say("Du är inte inloggad på GitHub. Kör: gh auth login --hostname github.com --git-protocol https --web");
  process.exit(2);
}
if (!slug) {
  const owner = gh(["api", "user", "--jq", ".login"]);
  if (!owner) {
    say("Kunde inte läsa ditt GitHub-konto. Kör: gh auth status --hostname github.com");
    process.exit(2);
  }
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const name = (pkg.name && pkg.name !== "sj-design-code-template" ? pkg.name : basename(process.cwd()))
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-");
  say(`Skapar det privata repot ${owner}/${name}`);
  if (!exec("gh", ["repo", "create", `${owner}/${name}`, "--private", "--source", ".", "--remote", "origin", "--push"], { env })) {
    say("Kunde inte skapa repot. Finns det redan ett med samma namn? Byt namn i package.json och försök igen.");
    process.exit(1);
  }
  slug = `${owner}/${name}`;
  // Mergade brancher tas bort automatiskt, så att repot inte fylls av gamla grenar.
  gh(["api", "-X", "PATCH", `repos/${slug}`, "-F", "delete_branch_on_merge=true", "--silent"]);
} else {
  // Någon annan (en kollega, Claude på webben eller @claude i GitHub) kan ha pushat
  // sedan sist. Hämta deras ändringar först och lägg våra ovanpå.
  const remoteHasBranch = run("git", ["ls-remote", "--heads", "origin", branch]);
  if (remoteHasBranch) {
    if (!exec("git", ["pull", "--rebase", "--autostash", "-q", "origin", branch])) {
      run("git", ["rebase", "--abort"]);
      say("\nDina ändringar krockar med ändringar som någon annan har laddat upp. Inget är förlorat.");
      say("Be Claude lösa konflikten (git pull --rebase) och kör sedan ship igen.");
      process.exit(1);
    }
    if (!argv.includes("--no-check") && run("git", ["rev-parse", "HEAD"]) !== sha) {
      say("Hämtade andras ändringar. Kontrollerar koden igen.");
      if (!exec("npx", ["tsc", "-b", "--noEmit"])) {
        say("\nKoden har fel efter att andras ändringar hämtats (se ovan). Rätta dem och kör ship igen.");
        process.exit(1);
      }
      if (!exec("node", ["scripts/smoke.mjs"])) {
        say("\nDen byggda sidan fungerar inte efter att andras ändringar hämtats. Rätta det och kör ship igen.");
        process.exit(1);
      }
    }
  }
  if (!exec("git", ["push", "-u", "origin", branch])) {
    say("Uppladdningen misslyckades (se ovan).");
    process.exit(1);
  }
}
sha = run("git", ["rev-parse", "HEAD"]);
say(`https://github.com/${slug}`);

// 4. Vercel --------------------------------------------------------------------
// Samma regel som scripts/vercel-ignore-build.sh: bara main, variant-* och preview-* byggs.
if (!/^(main$|variant-|preview-)/.test(branch)) {
  say(`\nBranchen ${branch} är uppladdad men byggs inte på Vercel (varje bygge lagras och kostar).`);
  say("Testa lokalt och merga till main när det är klart. Behövs en egen länk: döp branchen till variant-… eller preview-….");
  process.exit(0);
}
step("Publicerar på Vercel");
if (!linkedProject()) {
  if (!exec("node", ["scripts/vercel-link.mjs"])) process.exit(2);
}

const url = (await waitForGitDeployment()) ?? deployDirectly();
if (!url) {
  say("Publiceringen misslyckades. Be Claude titta på loggen: npx vercel logs eller vercel.com.");
  process.exit(1);
}
const alias = branch === "main" ? productionAlias(url) : null;
const brokenApi = await checkApi(alias ?? url);
say(`\nKlart! ${branch === "main" ? "Länken att dela" : "Förhandsvisning av branchen"}:\n  ${alias ?? url}`);
if (alias) say(`(Den här versionen: ${url})`);
// Förhandsvisningen som Slack, Teams och LinkedIn ser den. Bara huvudlänken: Vercels
// förhandslänkar ligger ofta bakom Vercels inloggning, som robotarna inte kommer förbi.
if (alias) {
  try {
    printShare(await checkShare(alias, { published: true }), "Förhandsvisningen när länken delas");
  } catch (error) {
    say(`Kunde inte kontrollera förhandsvisningen (${error.message}).`);
  }
}
if (brokenApi.length) {
  say(`\nVARNING: sidan är publicerad, men ${brokenApi.join(", ")} svarar med serverfel.`);
  say("Be Claude läsa Vercels loggar (Vercel-MCP:n get_runtime_logs, eller npx vercel logs).");
  process.exit(1);
}

// ---------------------------------------------------------------------------

/**
 * Anropar varje serverfunktion i api/ med GET efter publiceringen. Lokalt kör Vite filerna,
 * på Vercel gör Node det, och fel som bara syns där (till exempel en import som Node inte
 * hittar) ger 500. Andra svar (400, 401, 405) räknas som att funktionen startade.
 */
async function checkApi(base) {
  if (!existsSync("api")) return [];
  const names = readdirSync("api").filter((f) => /^[\w-]+\.ts$/.test(f)).map((f) => f.replace(/\.ts$/, ""));
  const broken = [];
  for (const name of names) {
    try {
      const res = await fetch(`${base}/api/${name}`, { signal: AbortSignal.timeout(20_000) });
      if (res.status >= 500) broken.push(`api/${name}.ts (${res.status})`);
    } catch {}
  }
  if (names.length && !broken.length) say(`Serverfunktionerna svarar (${names.map((n) => `api/${n}`).join(", ")}).`);
  return broken;
}

/** Vercel bygger själv vid push om GitHub-kopplingen finns. Vänta in resultatet. */
async function waitForGitDeployment() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let deployment = null;
  for (let i = 0; i < 8 && !deployment; i++) {
    await sleep(3000);
    const list = gh(["api", `repos/${slug}/deployments?sha=${sha}`, "--jq", "[.[] | {id, creator: .creator.login}]"]);
    deployment = JSON.parse(list || "[]").find((d) => /vercel/i.test(d.creator ?? ""));
  }
  if (!deployment) return null;
  say("Vercel bygger prototypen. Det tar ungefär en minut.");
  for (let i = 0; i < 120; i++) {
    const status = gh(["api", `repos/${slug}/deployments/${deployment.id}/statuses`, "--jq", ".[0] | {state, environment_url, target_url}"]);
    const s = JSON.parse(status || "{}");
    if (s.state === "success") return s.environment_url || s.target_url;
    if (s.state === "failure" || s.state === "error") {
      say(`Bygget misslyckades: ${s.target_url ?? ""}`);
      return null;
    }
    await sleep(5000);
  }
  say("Bygget tar ovanligt lång tid. Kolla vercel.com.");
  return null;
}

/** Utan GitHub-koppling: bygg och publicera direkt från datorn. */
function deployDirectly() {
  say("Publicerar direkt från datorn (ingen GitHub-koppling hos Vercel).");
  const out = vercel(["deploy", "--yes", ...(branch === "main" ? ["--prod"] : [])], { timeout: 600_000 });
  return out?.match(/https:\/\/[^\s]+\.vercel\.app/g)?.pop() ?? null;
}

function productionAlias(deploymentUrl) {
  const out = vercel(["inspect", deploymentUrl]);
  const aliases = out?.match(/https:\/\/[^\s]+\.vercel\.app/g) ?? [];
  return aliases.filter((a) => a !== deploymentUrl).sort((a, b) => a.length - b.length)[0] ?? null;
}
