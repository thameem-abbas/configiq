import { NextRequest } from 'next/server'

import { handleDeployModelFacts } from '@/lib/api/deploy-proxy'

export async function POST(req: NextRequest) {
  return handleDeployModelFacts(req)
}
