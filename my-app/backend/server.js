import express from 'express'
import cors from 'cors'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const app = express()
const PORT = process.env.PORT || 4000
const dbFile = path.resolve(__dirname, 'data.json')

const defaultState = {
  categories: [
    { id: 'food', label: 'Food', budget: 450, color: '#2563EB' },
    { id: 'groceries', label: 'Groceries', budget: 520, color: '#0EA5E9' },
    { id: 'transport', label: 'Transport', budget: 240, color: '#14B8A6' },
    { id: 'shopping', label: 'Shopping', budget: 400, color: '#8B5CF6' },
    { id: 'bills', label: 'Bills', budget: 720, color: '#F97316' },
    { id: 'entertainment', label: 'Entertainment', budget: 260, color: '#F43F5E' },
    { id: 'health', label: 'Health', budget: 320, color: '#22C55E' },
    { id: 'others', label: 'Others', budget: 180, color: '#94A3B8' },
  ],
  expenses: [],
  monthlyIncome: 2800,
  darkMode: false,
  notifications: true,
  recurringEnabled: true,
}

app.use(cors())
app.use(express.json())

function readState() {
  try {
    if (!fs.existsSync(dbFile)) {
      fs.writeFileSync(dbFile, JSON.stringify(defaultState, null, 2))
      return defaultState
    }
    const raw = fs.readFileSync(dbFile, 'utf8')
    return JSON.parse(raw)
  } catch (error) {
    console.error('Error reading DB file:', error)
    return defaultState
  }
}

function writeState(data) {
  try {
    fs.writeFileSync(dbFile, JSON.stringify(data, null, 2))
    return true
  } catch (error) {
    console.error('Error writing DB file:', error)
    return false
  }
}

app.get('/api/data/:userId', (req, res) => {
  const data = readState()
  res.json(data)
})

app.post('/api/data/:userId', (req, res) => {
  const payload = req.body
  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Invalid payload' })
  }

  const success = writeState(payload)
  if (!success) {
    return res.status(500).json({ error: 'Unable to save state' })
  }

  res.json({ ok: true, savedAt: new Date().toISOString() })
})

app.get('/api/status', (req, res) => {
  res.json({ status: 'ok', backend: 'expense-tracker', timestamp: new Date().toISOString() })
})

app.listen(PORT, () => {
  console.log(`Expense tracker backend running on http://localhost:${PORT}`)
})
