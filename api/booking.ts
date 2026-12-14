import { createBooking, requestOrigin } from '../server/core.js'
import { clientIp } from '../server/guard.js'
import { json } from './_respond.js'

export async function POST(request: Request) {
  try {
    const result = await createBooking(await request.text(), { ip: clientIp(request.headers), origin: requestOrigin(request) })
    return json(result.status, result.body)
  } catch {
    return json(400, { error: 'Invalid request' })
  }
}
