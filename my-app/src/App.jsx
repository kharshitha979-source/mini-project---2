import { useEffect, useMemo, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Tooltip,
  Legend,
} from 'chart.js'
import { Line, Doughnut } from 'react-chartjs-2'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'
import { fetchAppData, firebaseEnabled, syncAppData } from './firebase'
import { fetchRemoteData, saveRemoteData } from './api'
import './App.css'

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, ArcElement, Tooltip, Legend)

const defaultCategories = [
  { id: 'food', label: 'Food', budget: 450, color: '#2563EB' },
  { id: 'groceries', label: 'Groceries', budget: 520, color: '#0EA5E9' },
  { id: 'transport', label: 'Transport', budget: 240, color: '#14B8A6' },
  { id: 'shopping', label: 'Shopping', budget: 400, color: '#8B5CF6' },
  { id: 'bills', label: 'Bills', budget: 720, color: '#F97316' },
  { id: 'entertainment', label: 'Entertainment', budget: 260, color: '#F43F5E' },
  { id: 'health', label: 'Health', budget: 320, color: '#22C55E' },
  { id: 'others', label: 'Others', budget: 180, color: '#94A3B8' },
]

const initialState = {
  categories: defaultCategories,
  expenses: [],
  monthlyIncome: 2800,
  darkMode: false,
  notifications: true,
  recurringEnabled: true,
}

const periods = ['Daily', 'Weekly', 'Monthly']
const windowCategories = ['All', ...defaultCategories.map((category) => category.label)]

function getStorageData() {
  try {
    const saved = localStorage.getItem('expense-tracker-state')
    return saved ? JSON.parse(saved) : null
  } catch (error) {
    return null
  }
}

function saveStorageData(data) {
  localStorage.setItem('expense-tracker-state', JSON.stringify(data))
}

function getCategoryTotal(expenses, categoryId) {
  return expenses
    .filter((expense) => expense.category === categoryId)
    .reduce((sum, expense) => sum + Number(expense.amount), 0)
}

function getProgressColor(spent, budget) {
  const ratio = budget > 0 ? spent / budget : 0
  if (ratio >= 1) return 'bg-red-500'
  if (ratio >= 0.8) return 'bg-amber-500'
  return 'bg-emerald-500'
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(value)
}

function getPeriodSummary(expenses, period) {
  const now = new Date()
  return expenses.filter((expense) => {
    const date = new Date(expense.date)

    if (period === 'Daily') {
      return (
        date.getDate() === now.getDate() &&
        date.getMonth() === now.getMonth() &&
        date.getFullYear() === now.getFullYear()
      )
    }

    if (period === 'Weekly') {
      const start = new Date(now)
      start.setDate(now.getDate() - now.getDay())
      const end = new Date(start)
      end.setDate(start.getDate() + 6)
      return date >= start && date <= end
    }

    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear()
  })
}

function buildTrendData(categories, expenses) {
  const totals = categories.map((category) => ({
    label: category.label,
    value: getCategoryTotal(expenses, category.id),
    color: category.color,
  }))

  return {
    labels: totals.map((item) => item.label),
    datasets: [
      {
        label: 'Spent',
        data: totals.map((item) => item.value),
        backgroundColor: totals.map((item) => item.color),
      },
    ],
  }
}

function buildSpendingLine(expenses) {
  const now = new Date()
  const days = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(now)
    d.setDate(now.getDate() - (6 - idx))
    return d
  })

  const labels = days.map((day) => day.toLocaleDateString('en-US', { weekday: 'short' }))
  const data = days.map((day) => {
    return expenses
      .filter((expense) => {
        const date = new Date(expense.date)
        return (
          date.getDate() === day.getDate() &&
          date.getMonth() === day.getMonth() &&
          date.getFullYear() === day.getFullYear()
        )
      })
      .reduce((sum, expense) => sum + Number(expense.amount), 0)
  })

  return {
    labels,
    datasets: [
      {
        label: 'Spending',
        data,
        borderColor: '#22C55E',
        backgroundColor: 'rgba(34, 197, 94, 0.2)',
        fill: true,
        tension: 0.3,
      },
    ],
  }
}

function filterExpenses(expenses, query, categoryFilter) {
  return expenses.filter((expense) => {
    const matchesQuery = query
      ? expense.title.toLowerCase().includes(query.toLowerCase()) ||
        expense.notes.toLowerCase().includes(query.toLowerCase())
      : true
    const matchesCategory =
      categoryFilter === 'All' ||
      expense.category === defaultCategories.find((cat) => cat.label === categoryFilter)?.id
    return matchesQuery && matchesCategory
  })
}

function exportToExcel(data) {
  const worksheet = XLSX.utils.json_to_sheet(data)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses')
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([excelBuffer], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'expenses.xlsx'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

async function exportToPdf(elementId) {
  const doc = new jsPDF({ format: 'a4', unit: 'px' })
  const element = document.getElementById(elementId)
  if (!element) return

  const canvas = await html2canvas(element, { scale: 2 })
  const imgData = canvas.toDataURL('image/png')
  const imgProps = doc.getImageProperties(imgData)
  const pdfWidth = doc.internal.pageSize.getWidth()
  const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width

  doc.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight)
  doc.save('expense-dashboard.pdf')
}

function App() {
  const savedState = useMemo(() => getStorageData(), [])
  const [state, setState] = useState(savedState || initialState)
  const [selectedPeriod, setSelectedPeriod] = useState('Monthly')
  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('All')
  const [formState, setFormState] = useState({
    id: null,
    title: '',
    category: 'food',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    notes: '',
    recurring: false,
  })
  const [isEditing, setIsEditing] = useState(false)
  const [notification, setNotification] = useState('')

  const expenses = useMemo(() => state.expenses || [], [state.expenses])
  const categoryTotals = useMemo(
    () =>
      state.categories.map((category) => ({
        ...category,
        spent: getCategoryTotal(expenses, category.id),
      })),
    [state.categories, expenses],
  )

  const totalExpenses = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0)
  const savings = Number(state.monthlyIncome) - totalExpenses

  const filteredExpenses = useMemo(
    () => filterExpenses(expenses, searchTerm, categoryFilter),
    [expenses, searchTerm, categoryFilter],
  )

  const periodExpenses = useMemo(
    () => getPeriodSummary(expenses, selectedPeriod),
    [expenses, selectedPeriod],
  )

  const categoryTrendData = useMemo(() => buildTrendData(state.categories, expenses), [state.categories, expenses])
  const weeklySpendingData = useMemo(() => buildSpendingLine(expenses), [expenses])

  useEffect(() => {
    saveStorageData(state)
    saveRemoteData('defaultUser', state).catch(() => {})
    if (firebaseEnabled) {
      syncAppData('defaultUser', state).catch(() => {})
    }
    if (state.notifications) {
      const overBudget = categoryTotals.find((category) => category.spent > category.budget)
      if (overBudget) {
        setNotification(`${overBudget.label} has exceeded its budget!`)
      } else {
        setNotification('')
      }
    }
  }, [state, categoryTotals])

  useEffect(() => {
    document.body.classList.toggle('dark', state.darkMode)
  }, [state.darkMode])

  useEffect(() => {
    fetchRemoteData('defaultUser')
      .then((data) => {
        if (data) {
          setState((prevState) => ({ ...prevState, ...data }))
        }
      })
      .catch(() => {})

    if (firebaseEnabled) {
      fetchAppData('defaultUser').then((data) => {
        if (data) {
          setState((prevState) => ({ ...prevState, ...data }))
        }
      })
    }
  }, [])

  const handleCategoryBudgetChange = (categoryId, value) => {
    setState((prevState) => ({
      ...prevState,
      categories: prevState.categories.map((category) =>
        category.id === categoryId ? { ...category, budget: Number(value) } : category,
      ),
    }))
  }

  const handleFormChange = (field, value) => {
    setFormState((prev) => ({ ...prev, [field]: value }))
  }

  const resetForm = () => {
    setFormState({
      id: null,
      title: '',
      category: 'food',
      amount: '',
      date: new Date().toISOString().slice(0, 10),
      notes: '',
      recurring: false,
    })
    setIsEditing(false)
  }

  const handleSaveExpense = (event) => {
    event.preventDefault()
    const nextExpense = {
      ...formState,
      amount: Number(formState.amount),
      id: formState.id || crypto.randomUUID(),
    }

    const nextExpenses = isEditing
      ? expenses.map((expense) => (expense.id === formState.id ? nextExpense : expense))
      : [nextExpense, ...expenses]

    setState((prevState) => ({ ...prevState, expenses: nextExpenses }))
    resetForm()
  }

  const handleEditExpense = (expense) => {
    setFormState({
      id: expense.id,
      title: expense.title,
      category: expense.category,
      amount: expense.amount,
      date: expense.date,
      notes: expense.notes,
      recurring: expense.recurring,
    })
    setIsEditing(true)
  }

  const handleDeleteExpense = (expenseId) => {
    setState((prevState) => ({
      ...prevState,
      expenses: prevState.expenses.filter((expense) => expense.id !== expenseId),
    }))
  }

  const addCustomCategory = () => {
    const label = prompt('Enter a custom category name:')?.trim()
    if (!label) return
    const normalized = label.toLowerCase().replace(/\s+/g, '-')
    if (state.categories.some((category) => category.id === normalized)) return

    setState((prevState) => ({
      ...prevState,
      categories: [
        ...prevState.categories,
        {
          id: normalized,
          label,
          budget: 220,
          color: '#ea580c',
        },
      ],
    }))
  }

  return (
    <main className="main-shell px-4 py-8 transition-colors duration-300 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="relative overflow-hidden rounded-[2rem] border border-slate-200/75 bg-gradient-to-br from-sky-50 via-white to-emerald-50 p-6 shadow-[0_30px_80px_-40px_rgba(14,165,233,0.24)] backdrop-blur dark:border-slate-700/60 dark:from-slate-900 dark:via-slate-950 dark:to-slate-900 dark:shadow-[0_30px_80px_-40px_rgba(59,130,246,0.18)] sm:flex-row sm:items-center sm:justify-between">
          <div className="absolute inset-x-0 top-0 h-48 bg-[radial-gradient(circle_at_top_left,_rgba(56,189,248,0.2),_transparent_30%),radial-gradient(circle_at_bottom_right,_rgba(16,185,129,0.18),_transparent_35%)] blur-3xl" />
          <div className="relative z-10">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Expense Tracker</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-4xl">Modern Budget Dashboard</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">Track monthly budgets, recurring spending, and trends. Built with React, Tailwind, and Chart.js.</p>
          </div>
          <div className="relative z-10 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))}
              className="rounded-2xl border border-slate-300 bg-white/90 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400 hover:bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              {state.darkMode ? 'Light' : 'Dark'} mode
            </button>
            <button
              type="button"
              onClick={() => exportToPdf('dashboard-root')}
              className="glow-button glow-button-sky"
            >
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => exportToExcel(expenses)}
              className="glow-button glow-button-emerald"
            >
              Export Excel
            </button>
          </div>
        </div>
      </div>

        <section id="dashboard-root" className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-6">
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="glass-card">
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Total Income</p>
                <p className="mt-4 text-3xl font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(state.monthlyIncome)}</p>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Monthly income available for budgets and savings.</p>
              </div>
              <div className="glass-card">
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Total Expenses</p>
                <p className="mt-4 text-3xl font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(totalExpenses)}</p>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Expenses recorded this month across all categories.</p>
              </div>
              <div className="glass-card">
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Savings</p>
                <p className="mt-4 text-3xl font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(savings)}</p>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Remaining monthly budget after expenses.</p>
              </div>
              <div className="glass-card">
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Backend Sync</p>
                <p className="mt-4 text-3xl font-semibold text-slate-900 dark:text-slate-100">Online</p>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Remote sync uses the Express backend on port 4000.</p>
              </div>
            </section>

            <section className="grid gap-4 xl:grid-cols-[0.65fr_0.35fr]">
              <div className="glass-card">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Weekly trend</p>
                    <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Spending by day</h2>
                  </div>
                  <span className="badge">Last 7 days</span>
                </div>
                <div className="mt-6 rounded-[1.75rem] border border-slate-200/70 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/80">
                  <Line data={weeklySpendingData} options={{ responsive: true, plugins: { legend: { display: false } } }} />
                </div>
              </div>
              <div className="glass-card">
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Category spending</h2>
                <div className="mt-6 rounded-[1.75rem] border border-slate-200/70 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/80">
                  <Doughnut data={categoryTrendData} options={{ responsive: true, plugins: { legend: { position: 'bottom' } } }} />
                </div>
              </div>
            </section>

            <section className="glass-card">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Budget categories</p>
                  <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Remaining budgets</h2>
                </div>
                <button
                  type="button"
                  onClick={addCustomCategory}
                  className="rounded-2xl border border-slate-300 bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 dark:border-slate-600 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                >
                  Add category
                </button>
              </div>
              <div className="mt-6 grid gap-4 md:grid-cols-2">
                {categoryTotals.map((category) => {
                  const remaining = category.budget - category.spent
                  const progressWidth = category.budget > 0 ? Math.min((category.spent / category.budget) * 100, 100) : 0
                  return (
                    <div key={category.id} className="glass-card-alt">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">{category.label}</p>
                          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(category.spent)}</p>
                        </div>
                        <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-slate-600 dark:bg-slate-700 dark:text-slate-300">{category.budget ? `${Math.min(Math.round((category.spent / category.budget) * 100), 100)}%` : '0%'}</span>
                      </div>
                      <div className="mt-4 h-2 rounded-full bg-slate-200 dark:bg-slate-800">
                        <div className={`h-2 rounded-full ${getProgressColor(category.spent, category.budget)}`} style={{ width: `${progressWidth}%` }} />
                      </div>
                      <div className="mt-4 flex items-center justify-between gap-3 text-sm text-slate-600 dark:text-slate-400">
                        <span>Remaining {formatCurrency(remaining)}</span>
                        <span>Budget {formatCurrency(category.budget)}</span>
                      </div>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <input
                          type="number"
                          value={category.budget}
                          min="0"
                          onChange={(event) => handleCategoryBudgetChange(category.id, event.target.value)}
                          className="w-full rounded-2xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          placeholder="Set budget"
                        />
                        <div className="h-full rounded-2xl bg-slate-100 p-3 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-300">Category color: <span className="font-semibold text-slate-900 dark:text-slate-100">{category.color}</span></div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <section className="glass-card">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Summary</p>
                  <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Expense alerts</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{selectedPeriod}</span>
              </div>
              <div className="mt-6 grid gap-3">
                {periods.map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setSelectedPeriod(period)}
                    className={`w-full rounded-2xl px-4 py-3 text-left text-sm font-semibold transition ${selectedPeriod === period ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}
                  >
                    <span className="block">{period}</span>
                    <span className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">{formatCurrency(getPeriodSummary(expenses, period).reduce((sum, expense) => sum + Number(expense.amount), 0))} spent</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="glass-card">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Search</p>
                  <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Expense history</h2>
                </div>
                <select
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  className="rounded-2xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {windowCategories.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </div>
              <div className="mt-4">
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search expenses or notes"
                  className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </section>

            <section className="glass-card">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Notifications</p>
                  <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Budget alerts</h2>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">
                  <input
                    type="checkbox"
                    checked={state.notifications}
                    onChange={() => setState((prev) => ({ ...prev, notifications: !prev.notifications }))}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  Enable
                </label>
              </div>
              <p className="mt-5 text-sm leading-6 text-slate-600 dark:text-slate-400">{notification || 'No budget limits exceeded. Keep tracking to stay within budget.'}</p>
            </section>
          </aside>
        </section>

        <section className="mt-8 grid gap-6 xl:grid-cols-[0.62fr_0.38fr]">
          <div className="glass-card">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">Quick add</p>
                <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">Add new expense</h2>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">Recurring expenses are saved automatically.</p>
            </div>
            <form onSubmit={handleSaveExpense} className="mt-6 grid gap-4 sm:grid-cols-2">
              <label className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                <span>Title</span>
                <input
                  required
                  value={formState.title}
                  onChange={(event) => handleFormChange('title', event.target.value)}
                  className="w-full rounded-3xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  placeholder="Dinner with friends"
                />
              </label>
              <label className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                <span>Category</span>
                <select
                  value={formState.category}
                  onChange={(event) => handleFormChange('category', event.target.value)}
                  className="w-full rounded-3xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {state.categories.map((category) => (
                    <option key={category.id} value={category.id}>{category.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                <span>Amount</span>
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={formState.amount}
                  onChange={(event) => handleFormChange('amount', event.target.value)}
                  className="w-full rounded-3xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  placeholder="120"
                />
              </label>
              <label className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                <span>Date</span>
                <input
                  required
                  type="date"
                  value={formState.date}
                  onChange={(event) => handleFormChange('date', event.target.value)}
                  className="w-full rounded-3xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="space-y-2 text-sm text-slate-700 dark:text-slate-300 sm:col-span-2">
                <span>Notes</span>
                <textarea
                  value={formState.notes}
                  onChange={(event) => handleFormChange('notes', event.target.value)}
                  className="min-h-[112px] w-full rounded-3xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  placeholder="Add details for this expense"
                />
              </label>
              <label className="inline-flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={formState.recurring}
                  onChange={(event) => handleFormChange('recurring', event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                Mark as recurring expense
              </label>
              <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="submit"
                  className="rounded-3xl bg-sky-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-sky-700"
                >
                  {isEditing ? 'Update expense' : 'Add expense'}
                </button>
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-3xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  Clear
                </button>
              </div>
            </form>
          </div>

          <div className="space-y-6">
            <section className="glass-card">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Expense history</h2>
              <div className="mt-6 space-y-4 max-h-[550px] overflow-y-auto scrollbar-thin">
                {filteredExpenses.length === 0 ? (
                  <p className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">No expenses found. Add your first record to start tracking.</p>
                ) : (
                  filteredExpenses.map((expense) => {
                    const category = state.categories.find((item) => item.id === expense.category)
                    return (
                      <article key={expense.id} className="glass-card-alt transition hover:border-slate-300 dark:hover:border-slate-600">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">{expense.title}</p>
                            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{category?.label || 'Unknown'} · {new Date(expense.date).toLocaleDateString()}</p>
                          </div>
                          <p className="text-lg font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(expense.amount)}</p>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
                          <span className="rounded-full bg-slate-100 px-3 py-1 dark:bg-slate-800">{expense.recurring ? 'Recurring' : 'One-time'}</span>
                          <span>{expense.notes || 'No notes added'}</span>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleEditExpense(expense)}
                            className="rounded-2xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(expense.id)}
                            className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
                          >
                            Delete
                          </button>
                        </div>
                      </article>
                    )
                  })
                )}
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
  )
}

export default App
