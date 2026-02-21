# AI Mastermind Round Table

A multi-AI conversation interface where Claude, GPT-4o, Gemini, and Perplexity collaborate in real-time.

## Quick Start

### Backend
```bash
cd backend
cp .env.example .env
# Add your API keys to .env
npm install
npm run dev
```

### Frontend
```bash
cd frontend
cp .env.example .env.local
# Set VITE_API_URL=http://localhost:3001
npm install
npm run dev
```

## Modes
- **Solo** — One AI responds
- **Panel** — All AIs respond in parallel  
- **Debate** — AIs iterate on each other across multiple rounds
- **Deep** — Research agents gather → Claude synthesizes

## Deploy
- Backend → Railway.app (add env vars in dashboard)
- Frontend → Vercel (set VITE_API_URL to your Railway URL)
