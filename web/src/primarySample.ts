import { edition } from '@edition'
import { invitationSample } from './invitation'

const sample = edition.primarySample ?? invitationSample()
// Keep navigation and temporary assets scoped to the same local project.
export const primarySample = { ...sample, detail: { ...sample.detail, id: 'sample' } }
