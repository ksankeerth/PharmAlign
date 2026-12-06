<h1 align="center">PharmAlign</h1>

<p align="center">
  <b>Get new medicines to patients sooner, without handing a single decision to AI.</b><br/>
  PharmAlign does the reading, checking and searching in a medicine review.<br/>
  Your experts keep every judgement and every signature.
</p>

---

> **In the UAE, a new cancer medicine typically arrives 23 months after its first launch worldwide.**
> Only 31% of new cancer medicines from 2014 to 2023 were registered in the UAE and Saudi Arabia at all.
> <sub>Source: IQVIA Institute, [*Oncology Therapy Access in the Era of Personalized Medicine*](https://www.iqvia.com/insights/the-iqvia-institute/reports-and-publications/reports/oncology-therapy-access-in-the-era-of-personalized-medicine), 14 Aug 2025</sub>

Every month of that wait is a month a patient goes without. Part of it is slow, manual review work: one application, hundreds of pages, checked by hand against hundreds of laws, guidelines and standards, in English and Arabic.

## What changes for your agency

| Today | With PharmAlign |
|---|---|
| Officers start every dossier from page one | **The first read is done.** The facts are listed before anyone opens the file, each with its proof |
| Every check is worked through by hand | **Every check is already run.** Officers confirm or reject findings instead of hunting for them |
| Finding the right rule means searching many sites, in two languages | **Ask in plain words.** The answer comes with the exact quote and its source |
| A foreign regulator's change is noticed by chance | **Affected licences and cases are flagged** |
| Defending a decision means rebuilding it from emails | **Every step is on record:** who, when, on what evidence, under which rules |

**The result: your experts spend their time on judgement, not paperwork.**

## The questions regulators ask us

**Will the AI approve medicines?**
No. It reads, checks and suggests. It cannot approve, change or sign anything. A case officer reviews every finding, and a different person signs.

**Can we trust what it says?**
Every finding quotes a real document, matched word for word against the source. If it cannot find a source, it says so. It never guesses.

**Does it work in Arabic?**
Yes. The UAE library holds Arabic and English documents, and the AI reads and quotes both. Questions are asked in English today.

**Do we have to change how we work?**
No. It follows the steps you already use: review, then accept and sign. It just removes the manual reading and searching.

**Can we prove every decision afterwards?**
Yes. Every action is recorded with who, when and which version of the rules. Nobody can change the record later.

**What happens when the rules change?**
Rules are versioned. Update them once and new reviews use them, and every decision records the version it was made under.

## One platform, ready for any regulator

![The platform is the same in every country; each country brings its own rules, knowledge library and AI models](docs/images/platform.png)

The AI team, the review steps and the record are **the same everywhere**. A new country brings only **its rules**, **its knowledge library** and **AI models for its language**. The UAE runs today; [a walkthrough](demo/new-country/README.md) sets up Bahrain using nothing but the app's own forms.

## What's inside

- **Eight AI agents with one job each**, built with Google's Agent Development Kit on Gemini: they read the dossier, run the checks, write the recommendation, answer questions, test findings, compare with foreign approvals and watch foreign regulators.
- **A checked knowledge library** of 295 public documents from WHO, ICH, PIC/S, the Gulf Health Council, the EMA, the Emirates Drug Establishment and more ([full list](knowledge/SOURCES.md)). No document is used until it passes a quality check and a second person approves it.
- **One server that runs every case** and keeps the record. The agents see only what it gives them.

## See it for yourself

A working prototype with 20 demo cases, from new application to signed decision. One command, no API key:

```sh
scripts/dev.sh start     # then open http://localhost:5180
```

**In five minutes:** open a case → read the AI's findings and their quotes → ask the Knowledge Assistant a question → follow the case to its signature.

<sub>Prototype status: synthetic data only. The UI covers the UAE with two roles, Case Officer and Platform Admin. Runs on Google Cloud with five of the eight agents switched on; for the other three, a person does the work for now.</sub>

## Documentation

| For | Read |
|---|---|
| Running, testing, the repository layout | [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) |
| The server: API, pipeline, knowledge, agent tools | [server/README.md](server/README.md) |
| Each agent | `agents/<name>/README.md` |
| The knowledge library | [knowledge/README.md](knowledge/README.md) |
| Demo data and a new country | [demo/README.md](demo/README.md) |
| Deploying to the cloud | [infra/README.md](infra/README.md) |

See [NOTICE](NOTICE) for the license and the third-party documents.
