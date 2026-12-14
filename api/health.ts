import { health, requestOrigin } from '../server/core.js'
import { json } from './_respond.js'

export async function GET(request: Request) {
  const result = await health(requestOrigin(request))
  return json(result.status, result.body)
}
