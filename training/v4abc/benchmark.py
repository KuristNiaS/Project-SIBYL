"""Local Chrome forward-pass latency. No webcam, database, or network source."""
import json
import os
from pathlib import Path
import statistics
import random
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RAW = HERE.parent/"raw"


def main():
    speech = json.loads((RAW/"speech-v4.json").read_text())
    pool = [r[2:] for k,r in sorted(speech.items()) if r[2] and r[3]]
    inputs = random.Random(6404).sample(pool, 256)
    params = [json.loads((RAW/"abc"/f"full-{x}.json").read_text()) for x in "ABC"]
    chrome = os.getenv("CHROME",r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chrome,headless=True,
                                     args=["--disable-background-networking","--disable-sync"])
        page = browser.new_page()
        for script in [ROOT/"web"/"sequence.js",ROOT/"web"/"gru.js",HERE/"heads.js"]:
            page.add_script_tag(path=str(script))
        result = page.evaluate("""([params,inputs])=>{
          const models=params.map(createTrialPredictor), times=[[],[],[]], sums=[0,0,0];
          function run(i){
            const m=models[i], t0=performance.now();
            let sum=0;
            for(const [f,v,face,voice,t] of inputs)sum+=m(actingSequence(face,voice,t),f,v).both;
            const duration=performance.now()-t0;
            if(!Number.isFinite(sum)||sum<=0)throw Error("nonfinite");
            sums[i]+=sum;
            return duration*1000/inputs.length;
          }
          for(let k=0;k<4;k++)for(let i=0;i<3;i++)run(i);
          const orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[1,0,2],[0,2,1]];
          for(let n=0;n<18;n++)for(const i of orders[n%6])times[i].push(run(i));
          return {times,sums};
        }""",[params,inputs])
        version=browser.version
        browser.close()
    report=dict(browser=version, batch=len(inputs), warmups=4, rounds=18, units="microseconds per window",
                includes="sequence construction and prediction", models={})
    for i,name in enumerate("ABC"):
        times=result["times"][i]
        report["models"][name]=dict(median=statistics.median(times), rounds=times, checksum=result["sums"][i])
        print(name, statistics.median(times))
    (HERE/"latency.json").write_text(json.dumps(report,indent=2)+"\n")


if __name__=="__main__":
    main()
