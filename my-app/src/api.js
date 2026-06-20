const API_BASE_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000'

export async function fetchRemoteData(userId) {
  const response = await fetch(`${API_BASE_URL}/api/data/${userId}`)
  if (!response.ok) {
    throw new Error('Failed to fetch remote data')
  }
  return response.json()
}

export async function saveRemoteData(userId, data) {
  const response = await fetch(`${API_BASE_URL}/api/data/${userId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  })
  if (!response.ok) {
    throw new Error('Failed to save remote data')
  }
  return response.json()
}
