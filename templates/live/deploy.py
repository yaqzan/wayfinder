#!/usr/bin/env python3.11
"""Deploy (or update) a trip's live itinerary Worker.

    py templates\live\deploy.py <trip-name>              # validate, ensure KV, push plan, deploy, print URL
    py templates\live\deploy.py <trip-name> --push       # validate + push plan.json to KV only (no redeploy)
    py templates\live\deploy.py <trip-name> --dev        # validate + run locally (wrangler dev, local KV) on 127.0.0.1:8787
    py templates\live\deploy.py <trip-name> --pull       # download checks/log/overrides from KV into trips\<name>\live\

Needs: node + the worker's local wrangler (npm i in templates\live\worker), and Cloudflare auth
(`npx wrangler login` once, or CLOUDFLARE_API_TOKEN with Workers Scripts + KV write scopes).
CLOUDFLARE_ACCOUNT_ID is only needed when that sign-in can see several accounts, or when this computer
has a cloudflared tunnel on another account: the deploy uses the tunnel's account without asking.
Token for the app gate: trips\<name>\live\.token (created if missing).
"""
import argparse, json, os, secrets, subprocess, sys, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LIVE = os.path.join(ROOT, "templates", "live")
WORKER = os.path.join(LIVE, "worker")
NPX = shutil.which("npx.cmd") or shutil.which("npx") or "npx"


def run(args, cwd=WORKER, check=True, capture=False, env=None):
    print("  $", " ".join(args))
    # wrangler writes UTF-8; Windows' default code page can't decode its banner
    r = subprocess.run(args, cwd=cwd, encoding="utf-8", errors="replace", capture_output=capture, env=env)
    if check and r.returncode != 0:
        if capture:
            print(r.stdout, r.stderr)
        sys.exit("command failed: %s" % " ".join(args))
    return r


def account_id():
    if os.environ.get("CLOUDFLARE_ACCOUNT_ID"):
        return os.environ["CLOUDFLARE_ACCOUNT_ID"]
    # fall back to any cloudflared tunnel credential on this machine (they carry AccountTag)
    d = os.path.expanduser("~/.cloudflared")
    if os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith(".json"):
                try:
                    return json.load(open(os.path.join(d, f)))["AccountTag"]
                except Exception:
                    pass
    return ""


def signed_in_account():
    """The account `wrangler login` (or the API token) belongs to, when there is exactly one."""
    r = run([NPX, "wrangler", "whoami", "--json"], capture=True, check=False)
    try:
        accounts = json.loads(r.stdout).get("accounts") or []
    except ValueError:
        accounts = []
    if not accounts:
        sys.exit("no Cloudflare account found: run `npx wrangler login` in templates\\live\\worker")
    if len(accounts) > 1:
        sys.exit("this sign-in has several Cloudflare accounts. Set CLOUDFLARE_ACCOUNT_ID to one of:\n"
                 + "\n".join("  %s  %s" % (x["id"], x["name"]) for x in accounts))
    return accounts[0]["id"]


def find_namespace(title, env):
    r = run([NPX, "wrangler", "kv", "namespace", "list"], capture=True, env=env)
    try:
        return next((n["id"] for n in json.loads(r.stdout) if n["title"] == title), None)
    except ValueError:
        sys.exit("could not read the list of KV namespaces:\n" + r.stdout + r.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("trip")
    ap.add_argument("--push", action="store_true")
    ap.add_argument("--dev", action="store_true")
    ap.add_argument("--pull", action="store_true")
    ap.add_argument("--port", type=int, default=8787)
    a = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")   # never die printing wrangler's emoji

    trip_dir = os.path.join(ROOT, "trips", a.trip)
    plan_path = os.path.join(trip_dir, "plan.json")
    live_dir = os.path.join(trip_dir, "live")
    os.makedirs(live_dir, exist_ok=True)
    if not os.path.exists(plan_path):
        sys.exit("no plan.json at %s" % plan_path)

    # 1. validate
    r = subprocess.run([sys.executable, os.path.join(LIVE, "validate.py"), plan_path, "--quiet",
                        "--itinerary", os.path.join(trip_dir, "ITINERARY.md")], text=True)
    if r.returncode != 0:
        sys.exit("plan.json does not validate; fix it first")
    plan = json.load(open(plan_path, encoding="utf-8"))
    name = "wf-" + plan["trip"]["name"]

    # 2. token
    tok_path = os.path.join(live_dir, ".token")
    if not os.path.exists(tok_path):
        open(tok_path, "w").write(secrets.token_urlsafe(24))
        print("  created", tok_path)
    token = open(tok_path).read().strip()

    if not os.path.isdir(os.path.join(WORKER, "node_modules")):
        run([NPX.replace("npx", "npm"), "install"])

    domain = plan["trip"].get("domain")

    if a.dev:
        # local: KV in .wrangler/state, plan pushed to the local namespace, no auth needed
        toml = render_toml(name, account_id() or "local", "local", None)
        open(os.path.join(WORKER, "wrangler.toml"), "w").write(toml)
        run([NPX, "wrangler", "kv", "key", "put", "plan", "--path", plan_path, "--binding", "KV", "--local"])
        os.environ["TOKEN"] = token
        open(os.path.join(WORKER, ".dev.vars"), "w").write("TOKEN=%s\n" % token)
        print("\n  http://127.0.0.1:%d/?k=%s\n" % (a.port, token))
        run([NPX, "wrangler", "dev", "--local", "--ip", "127.0.0.1", "--port", str(a.port)], check=False)
        return

    acct = account_id() or signed_in_account()
    env = {**os.environ, "CLOUDFLARE_ACCOUNT_ID": acct}

    # 3. KV namespace (one per trip), id remembered next to the plan
    meta_path = os.path.join(live_dir, "cloudflare.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    if not meta.get("kv_id"):
        # wrangler.toml's account id beats the environment, and an earlier --dev may have left "local" there
        toml = render_toml(name, acct, "pending", None)
        open(os.path.join(WORKER, "wrangler.toml"), "w").write(toml)
        # Look before creating: a deploy that failed partway may already have made it.
        kv_id = find_namespace(name + "-kv", env)
        if not kv_id:
            run([NPX, "wrangler", "kv", "namespace", "create", name + "-kv"], capture=True, env=env)
            kv_id = find_namespace(name + "-kv", env)
        if not kv_id:
            sys.exit("the new KV namespace is not listed yet; run this again")
        meta["kv_id"] = kv_id
        json.dump(meta, open(meta_path, "w"), indent=2)
        print("  KV namespace", meta["kv_id"])
    toml = render_toml(name, acct, meta["kv_id"], domain)
    open(os.path.join(WORKER, "wrangler.toml"), "w").write(toml)

    if a.pull:
        # `get` fails the same way for a missing key and a failed read, so list the keys first. Any failed
        # read stops here: it must never replace an earlier copy.
        r = run([NPX, "wrangler", "kv", "key", "list", "--binding", "KV", "--remote"], capture=True, env=env)
        saved = {k["name"] for k in json.loads(r.stdout)}
        for key in ("checks", "log", "overrides"):
            path = os.path.join(live_dir, key + ".json")
            if key in saved:
                r = run([NPX, "wrangler", "kv", "key", "get", key, "--binding", "KV", "--remote"], capture=True, env=env)
                open(path, "w", encoding="utf-8").write(r.stdout)
                print("  pulled", key)
            elif os.path.exists(path):
                print("  nothing online for", key + "; kept the earlier copy")
            else:
                open(path, "w", encoding="utf-8").write("{}")
                print("  nothing recorded for", key)
        return

    # 4. push plan
    run([NPX, "wrangler", "kv", "key", "put", "plan", "--path", plan_path, "--binding", "KV", "--remote"], env=env)
    if a.push:
        print("  plan pushed; the Worker picks it up within 60 s")
        return

    # 5. deploy, with the token in the same upload: a later step can fail (the custom domain) after the app is online
    open(os.path.join(WORKER, ".dev.vars"), "w").write("TOKEN=%s\n" % token)
    r = run([NPX, "wrangler", "deploy", "--secrets-file", ".dev.vars"], capture=True, env=env)
    print(r.stdout[-1500:])
    import re
    m = re.search(r"https://\S+\.workers\.dev", r.stdout)
    url = "https://" + domain if domain else (m.group(0) if m else "<workers.dev url>")
    meta["url"] = url
    json.dump(meta, open(meta_path, "w"), indent=2)
    print("\n  Home-screen URL (open in Safari, Share -> Add to Home Screen):\n  %s/?k=%s\n" % (url, token))


def render_toml(name, acct, kv, domain):
    t = open(os.path.join(WORKER, "wrangler.template.toml")).read()
    routes = "\n[[routes]]\npattern = \"%s\"\ncustom_domain = true\n" % domain if domain else ""
    return (t.replace("{{NAME}}", name).replace("{{ACCOUNT_ID}}", acct).replace("{{KV_ID}}", kv)
             .replace("{{ROUTES}}", routes))


if __name__ == "__main__":
    main()
