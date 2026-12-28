import { API_ENDPOINTS } from '@/constants/APIEndpoints'
import { STORAGE_KEYS } from '@/constants/base'
import useAxios from '@/hooks/useAxios'
import StorageService from '@/utils/storage'
import { useEffect, useState } from 'react'

export interface ProviderProfile {
  id: number
  name: string
  specialty: string
  provider_type: string
  logo_url?: string
  city?: string
  location?: string
}

/**
 * The three personas the app has screens for, and the one it has no screens
 * for: `unknown` means the profile call has not answered. It is deliberately
 * not a persona — guessing one hands a doctor the pharmacy app.
 */
export type Persona = 'doctor' | 'lab' | 'pharmacy' | 'unknown'

/**
 * `Lab` and `Diagnostic Center` are two `provider_type` values for one persona:
 * both take bookings for tests, work the same queue and upload the same
 * reports. They are separate on the backend because the admin directory lists
 * them separately, which is not a reason for the app to have two of everything.
 */
const LAB_TYPES = ['Lab', 'Diagnostic Center']

export function useProviderType() {
  const [providerType, setProviderType] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const { requestGET } = useAxios<ProviderProfile>(API_ENDPOINTS.GET_PROFILE_PROVIDER)

  const load = async () => {
    setIsLoading(true)
    const token = await StorageService.getItem(STORAGE_KEYS.ACCESS_TOKEN)
    if (!token) { setFailed(true); setIsLoading(false); return }
    try {
      const res = await requestGET()
      // `requestGET` returns the error object rather than throwing, so a failed
      // call has no 200 and no `provider_type` — which must stay unknown.
      if (res?.status === 200 && res.data?.provider_type) {
        setProviderType(res.data.provider_type)
        setFailed(false)
      } else {
        setFailed(true)
      }
    } catch {
      setFailed(true)
    } finally { setIsLoading(false) }
  }

  useEffect(() => { load() }, [])

  const isDoctor = providerType === 'Doctor'
  const isLab = LAB_TYPES.includes(providerType ?? '')
  // An unrecognised type on a profile we *did* read is a pharmacy — that is the
  // backend's default partner. A profile we could not read is nothing: a doctor
  // whose call timed out used to be handed the pharmacy app.
  const isChemist = providerType !== null && !isDoctor && !isLab

  const persona: Persona = isDoctor ? 'doctor' : isLab ? 'lab' : isChemist ? 'pharmacy' : 'unknown'

  return { providerType, persona, isDoctor, isLab, isChemist, isLoading, failed, reload: load }
}
