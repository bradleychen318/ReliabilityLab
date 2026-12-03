"""Build both a static website and a sendable standalone browser file."""

import argparse
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
IMPORT = re.compile(r"(\bfrom\s+['\"])\./([a-z-]+\.js)(['\"])")


def json_script(value):
    return json.dumps(value, ensure_ascii=True).replace("<", r"\u003c")


def build(destination, standalone):
    html = (ROOT/"web/index.html").read_text("utf-8").replace('data-theme="light"', 'data-theme="light" data-runtime="browser"')
    app_script = '<script type="module" src="/app.js"></script>'
    style_link = '<link rel="stylesheet" href="/styles.css">'
    js = {file.name:file.read_text("utf-8") for file in (ROOT/"web").glob("*.js")}
    payload = {"worker":js.pop("browser-worker.js"),"sources":{
        "engine/"+item.name:item.read_text("utf-8") for item in (ROOT/"engine").glob("*.py")
    }}
    css = (ROOT/"web/styles.css").read_text("utf-8")
    destination.mkdir(parents=True,exist_ok=True)
    (destination/"index.html").write_text(html.replace('src="/','src="./').replace('href="/','href="./'),"utf-8")
    (destination/"styles.css").write_text(css,"utf-8")
    (destination/"browser-payload.json").write_text(json.dumps(payload,ensure_ascii=False),"utf-8")
    for name, source in js.items():
        (destination/name).write_text(source,"utf-8")
    if standalone:
        order=[]
        def add(name):
            for candidate in IMPORT.findall(js[name]):
                if candidate[1] not in order:
                    add(candidate[1])
            if name not in order:
                order.append(name)
        add("app.js")
        bootstrap = "\n".join([
            "<script type=\"module\">",
            "window.RELIABILITY_BROWSER_PAYLOAD=" + json_script(payload) + ";",
            "const code=" + json_script(js) + ";",
            "const urls={};",
            "for(const name of " + json_script(order) + "){",
            r"""const source=code[name].replace(/(\bfrom\s+['"])\.\/([a-z-]+\.js)(['"])/g,(_,a,b,c)=>a+urls[b]+c);""",
            "urls[name]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));",
            "}",
            "await import(urls['app.js']);",
            "</script>",
        ])
        inline=html.replace(app_script,bootstrap).replace(style_link,"<style>\n"+css+"\n</style>")
        standalone.parent.mkdir(parents=True,exist_ok=True)
        standalone.write_text(inline,"utf-8")


if __name__ == "__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("destination",type=Path)
    cli.add_argument("--standalone",type=Path)
    args=cli.parse_args()
    build(args.destination,args.standalone)
