# character-gen: karaktere që krijohen vetë

Nga një histori, ose nga një figurë që ngarkon përdoruesi, te një karakter që lëviz. Askush nuk vendos asgjë me dorë.

1. **Modeli i figurave** vizaton dy fletë: trupin në tri pjesë dhe tetë fytyra (`painters.py`).
2. **Matja** gjen kyçet, sytë, gojën dhe ngjyrat (`measure.py`, `faces.py`). Një fletë e gabuar kthehet mbrapsht bashkë me
   arsyen, më së shumti tri herë.
3. **Paketa** `erkasa.character/1` ndërtohet, kontrollohet nga Character Runtime dhe provohet me çdo lëvizje të miratuar.
4. Dalin `movements.png` (pozat), `expressions.png` (fytyrat) dhe `movements.mp4` (filmi, nëse ka FFmpeg).

## Nisja

Nga rrënja e repos, pas `pnpm install`:

```bash
python -m pip install -r tools/character-gen/requirements.txt
# te .env: DASHSCOPE_API_KEY (QWEN_WORKSPACE_ID nuk është i detyrueshëm)
pnpm character:create check       # a është gjithçka gati? nuk kërkon asnjë figurë
pnpm character:create example     # Dritani, nga historia e shembullit
```

Rezultati: `storage/characters/dritan/`. Dosja `storage/` nuk hyn në Git.

| Komanda                                         | Çfarë bën                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| `check`                                         | Kontrollon Python, Node, FFmpeg dhe nëse shërbimi e pranon çelësin, pa kërkuar figura |
| `example`                                       | Një person nga historia e shembullit (`--only Lea` për një tjetër)                    |
| `story HISTORIA.txt PERSONAZHET.json`           | Personazhet e një historie                                                            |
| `upload FIGURA.png EMRI man\|woman`             | Karakteri kryesor nga figura e përdoruesit                                            |
| `sheets PJESET.png FYTYRAT.png EMRI man\|woman` | Nga dy fleta që ekzistojnë, pa asnjë shërbim                                          |

- `--keep-body`: ruan trupin që doli mirë dhe kërkon vetëm fytyrat e reja.
- `--budget N`: më së shumti sa figura lejohet të kërkojë (4 nëse nuk thuhet).
- `--model ID`: një model tjetër i të njëjtit shërbim, p.sh. `qwen-image-2.1-turbo`.
- `QWEN_WORKSPACE_ID` ka formën `llm-...` (jo vetëm shifra); mund të vihet edhe e gjithë "API Host" nga konsola. Pa të
  përdoret adresa e përbashkët e Singaporit.
- `--paint cloudflare`: Cloudflare Workers AI (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`).
- Çdo figurë që kthehet ruhet te `storage/characters/_pictures/`.

## Kufijtë

- Lidhja me Qwen dhe Cloudflare është provuar vetëm me një server prove, jo ende me shërbimin e vërtetë.
- Karakteri ka vetëm pamjen anash, majtas dhe djathtas. Përballë, 3/4 dhe nga prapa mungojnë.
- Vetëm të rritur (18–85 vjeç): trupi i një fëmije ka përmasa të tjera.
- Personazhet e historisë (`PERSONAZHET.json`) ende nuk i nxjerr programi vetë.
- Karakteri del `pending`. Në bibliotekë hyn vetëm me miratim.
