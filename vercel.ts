import { vercelConfig } from './deployment/vercel-config.ts'

export const config = vercelConfig(process.env.STORELY_API_ORIGIN, process.env.VITE_STORELY_VOICE_ORIGIN)
