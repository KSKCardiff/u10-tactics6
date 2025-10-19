# U10 7v7 Positioning Coach (React + Vite + Tailwind)

An interactive 3×3-zone pitch to help U10 players learn where to stand and how to shift as the ball moves.
- Green is Yetkin's team, Red is the opposition.
- Click a player from the team in possession to pass.
- Players automatically compact toward the ball side and adjust depth based on possession.
- Auto Pass shows continuous pass patterns.

## Local Development

```bash
npm install
npm run dev
```
Open the printed local URL in your browser.

## Deploy to Vercel (Recommended)

1. Create a new GitHub repository and push this project:
   ```bash
   git init
   git add .
   git commit -m "init: u10 positioning coach"
   git branch -M main
   git remote add origin https://github.com/<your-username>/u10-positioning-coach.git
   git push -u origin main
   ```
2. Go to Vercel → **New Project** → **Import Git Repository** → select your repo.
3. Framework preset: **Vite** (Vercel auto-detects). No build changes needed.
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Click **Deploy**. Done 🎉

## Tech Stack
- React + Vite
- Tailwind CSS

## Notes
- No server required. Pure static front-end.
- If you want to change UI text to Turkish, edit `src/App.jsx` strings.
