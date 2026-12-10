# rachel-lowy.com

Rachel Lowy's academic website: plain HTML, CSS and JavaScript, hosted free on GitHub Pages.
It has no build step and no framework.

- **All text, photos, colors and fonts** live in one file, `content/site.json`.
- **Your editor** (`editor.html`) changes that file for you, with a live preview, and saves to GitHub.
- **Publications** update themselves from Google Scholar every Monday.

## What's in here

| File | What it does |
|---|---|
| `index.html`, `portfolio.html`, `publications.html`, `project.html` | The pages. They're tiny shells; `site.js` fills them in. |
| `site.js` | Builds every page from your content, and runs the Academic / Simple / Pictures switch. |
| `style.css` | Layout and default styles. Colors and fonts come from `content/site.json`. |
| `content/site.json` | All your words, links, photo choices, colors and fonts. |
| `data/publications.json` | Your Google Scholar list (written by the weekly update; don't edit by hand). |
| `media/` | Photos, videos and PDFs you upload in the editor. |
| `editor.html`, `editor.js` | Your editing tool. |
| `logo.svg` | Your block logo; also the icon in the browser tab. |
| `scripts/update_scholar.py`, `.github/workflows/update-publications.yml` | The weekly Google Scholar update. |
| `CNAME` | Tells GitHub Pages to use rachel-lowy.com. |

## One-time setup

### 1. Put the files on GitHub

Use your existing repository, `rachel-lowy/rachel-lowy.github.io`.

The easiest way is **GitHub Desktop** (desktop.github.com): clone the repository, delete the old site files, copy everything from this folder in, then "Commit" and "Push."

If you upload through the github.com website instead ("Add file" → "Upload files"), note that your computer hides the `.github` folder. Make the update file by hand: "Add file" → "Create new file", name it `.github/workflows/update-publications.yml`, and paste in the contents of that file.

### 2. Turn on GitHub Pages and your domain

In the repository: **Settings → Pages**

- Source: **Deploy from a branch**, branch **main**, folder **/ (root)**.
- Custom domain: `rachel-lowy.com`.

Then add these DNS records for rachel-lowy.com in Squarespace (Domains → rachel-lowy.com → DNS). **Leave the Google Workspace email (MX) records alone.**

| Type  | Host | Value |
|-------|------|-------|
| A     | @    | 185.199.108.153 |
| A     | @    | 185.199.109.153 |
| A     | @    | 185.199.110.153 |
| A     | @    | 185.199.111.153 |
| CNAME | www  | rachel-lowy.github.io |

Remove any other A records for `@` that point to Squarespace. After the domain connects (it can take up to a day), turn on **Enforce HTTPS** in Settings → Pages.

### 3. Run the first Google Scholar update

**Actions** tab → **Update publications from Google Scholar** → **Run workflow**. After that it runs by itself every Monday.

If it reports "Could not reach Google Scholar," Google blocked it that time. Nothing breaks: your site keeps the last list, and it tries again next week (or run it again by hand later).
If it fails with a permissions error, go to Settings → Actions → General → Workflow permissions and choose **Read and write permissions**.

### 4. Make a key for the editor (about two minutes)

The editor saves to GitHub using a personal access token, which works like a password that can only touch this one repository.

1. Go to github.com → your photo → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Name: `Website editor`. Expiration: up to a year (put a reminder in your calendar).
3. Repository access: **Only select repositories** → `rachel-lowy.github.io`.
4. Permissions → Repository permissions → **Contents: Read and write**. Nothing else.
5. Generate, and copy the token (it starts with `github_pat_`).

Treat it like a password: don't email it or paste it anywhere except the editor. If it ever leaks, delete it on that same GitHub page and make a new one.

## Editing your site

1. Open **rachel-lowy.com/editor.html** (or rachel-lowy.github.io/editor.html before your domain is connected).
2. The first time, click **GitHub connection**, paste your token, and click **Connect and load**. The token is saved only in that browser on that computer.
3. Pick a section on the left. The preview on the right updates as you type. Use the Preview menu to see other pages, and **Phone** to check the phone layout.
4. Press **Save to website** (or Ctrl/Cmd + S). Your live site updates in about a minute.

Good to know:

- **Formatting in text boxes:** `**bold**`, `*italic*`, `[link text](https://example.com)`.
- **Three versions:** visitors can read the site as **Academic** (the default), **Simple** or **Pictures**. At the top of each editor section, switch **Editing** between Academic, Simple and Pictures. Fields marked with a colored version tag change only that version; leave one empty and the site shows the Academic text (Pictures falls back to Simple first). The preview switches with you. Simple mode can show short points with emoji; Pictures mode shows picture tiles and bigger photos.
- **Link to a version:** add `?mode=simple` or `?mode=pictures` to any address, e.g. rachel-lowy.com/?mode=simple.
- **Job market box:** turn it on or off, choose where it sits (beside or under your photo), pick an emoji, write the heading and sentence, and add, remove or reorder its links (CV, Teaching, Research, Portfolio, Publications or any web address). Leave the links empty for words only.
- **Accessibility checks:** this tab lists pictures that need a description and colors that are too light (with a red number if anything needs fixing), plus suggestions such as projects without photos for Pictures mode.
- **HTML & code:** open any of the site's files, edit them directly, download them, or save them to the website. You can also download the page in the preview as one HTML file.
- **Photos and videos:** Upload in any photo slot, or in **Files**. Big photos are shrunk automatically. Videos up to 25 MB can be uploaded; for longer videos, put them on YouTube or Vimeo (unlisted is fine) and paste the link into the slot.
- **Always describe your photos** in the "Describe the photo" box. Screen reader users rely on it.
- **Colors & fonts:** try the palettes, adjust any color, and switch fonts. The readability check tells you if text gets too faint. Nothing goes live until you Save.
- **Publications:** feature papers on the homepage, hide any, add a badge like "Best Paper," or a simple summary. Papers not on Scholar yet go under "Not on Scholar yet."
- **Project story pages:** in Portfolio, open a project and click "Create a full project story page."
- **Unsaved work** is kept in the browser if you close the tab, and the editor offers to restore it. Uploaded files that weren't saved yet do need to be uploaded again.
- **Download backup** saves a copy of all your content to your computer.

The editor page is public but harmless: without your token, nobody can save anything. It's hidden from search engines.

## Previewing on your own computer (optional)

The pages read their content with JavaScript, so double-clicking `index.html` won't work. Instead, open a terminal in this folder and run:

```
python3 -m http.server
```

Then visit http://localhost:8000 (and http://localhost:8000/editor.html).
