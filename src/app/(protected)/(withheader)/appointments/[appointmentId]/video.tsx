import PrimaryButton from '@/components/common/PrimaryButton'
import ThemedText from '@/components/common/ThemedText'
import VideoConsultationRoom from '@/components/video/VideoConsultationRoom'
import { API_ENDPOINTS } from '@/constants/APIEndpoints'
import { Colors } from '@/constants/Colors'
import { tokens } from '@/constants/designTokens'
import useAxios from '@/hooks/useAxios'
import { formatSlotLabel } from '@/utils/appointmentUi'
import { iVideoTokenResponse } from '@/interfaces/provider'
import { replaceUrlParams } from '@/utils/base'
import { Ionicons } from '@expo/vector-icons'
import { RelativePathString, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import Toast from 'react-native-toast-message'

const CHECKLIST = [
  { icon: 'wifi' as const, text: 'Stable internet connection' },
  { icon: 'videocam' as const, text: 'Camera and microphone enabled' },
  { icon: 'medkit' as const, text: 'Patient chart ready for notes' },
]

const AUDIO_CHECKLIST = [
  { icon: 'wifi' as const, text: 'Stable internet connection' },
  { icon: 'mic' as const, text: 'Microphone enabled' },
  { icon: 'medkit' as const, text: 'Patient chart ready for notes' },
]

const ProviderVideoConsultationLobby = () => {
  const router = useRouter()
  const { appointmentId, patientName, scheduledAt, mode } = useLocalSearchParams<{
    appointmentId: string; patientName?: string; scheduledAt?: string; mode?: string
  }>()
  /*
   * A voice call is the same room, not a second call stack. `HMSPrebuilt` (room-kit
   * 1.3.2) exposes no option to join with the camera muted and the SDK instance it
   * builds is not reachable from here, so this cannot silently start video-off —
   * the lobby says to turn the camera off instead of pretending.
   */
  const audioOnly = mode === 'audio'
  const [tokenData, setTokenData] = useState<iVideoTokenResponse | null>(null)
  const [joining, setJoining] = useState(false)
  const videoTokenUrl = replaceUrlParams(API_ENDPOINTS.APPOINTMENT_VIDEO_TOKEN, { appointmentId })
  const { requestPOST } = useAxios<iVideoTokenResponse>(videoTokenUrl, true)
  // The doctor leaving is what ends the consultation — nothing else completes
  // it, and an appointment left in_progress can never be rated by the patient.
  const videoEndUrl = replaceUrlParams(API_ENDPOINTS.APPOINTMENT_VIDEO_END, { appointmentId })
  const { requestPOST: endCall } = useAxios(videoEndUrl, true)

  const joinCall = async () => {
    setJoining(true)
    const res = await requestPOST({})
    setJoining(false)
    if (res.status === 200) setTokenData(res.data)
    else Toast.show({ type: 'error', text1: 'Could not join consultation' })
  }

  if (tokenData) {
    return (
      <VideoConsultationRoom
        authToken={tokenData.auth_token}
        userName={tokenData.user_name}
        mock={tokenData.mock}
        onLeave={async () => {
          // Awaited, so the detail screen's own fetch reads the closed
          // consultation rather than racing it and showing it still running.
          try {
            await endCall({})
          } catch {
            // `requestPOST` rethrows, which used to leave the doctor in the
            // room with no error and the appointment stuck `in_progress` —
            // unratable and unpaid. Say so, then leave anyway: staying in a
            // room they have hung up on helps nobody.
            Toast.show({
              type: 'error',
              text1: 'Could not close the consultation',
              text2: 'Mark it completed from the appointment if it stays open.',
            })
          }
          router.replace({
            pathname: '/appointments/[appointmentId]' as RelativePathString,
            params: { appointmentId, patient_name: patientName || 'Patient', scheduled_at: scheduledAt || '', status: 'completed' },
          })
        }}
      />
    )
  }

  const scheduledLabel = scheduledAt ? formatSlotLabel(scheduledAt) : undefined

  return (
    <View className='flex-1 px-[5%] pt-[24px]' style={{ backgroundColor: tokens.surface.page }}>
      <View className='bg-white rounded-[16px] p-[20px] border border-primary/10'>
        <ThemedText size='largeHeading' className='font-bold'>Before you join</ThemedText>
        {patientName ? <ThemedText className='mt-[8px] font-semibold text-[17px]'>{patientName}</ThemedText> : null}
        {scheduledLabel ? <ThemedText size='small' className='text-secondaryTextColor mt-[4px]'>{scheduledLabel}</ThemedText> : null}
        <ThemedText className='text-secondaryTextColor mt-[16px]'>
          {audioOnly
            ? 'Encrypted consultation. Turn your camera off in the call controls for a voice-only call.'
            : 'Encrypted consultation. Add prescription notes after the call.'}
        </ThemedText>
        <View className='mt-[16px] gap-[10px]'>
          {(audioOnly ? AUDIO_CHECKLIST : CHECKLIST).map((item) => (
            <View key={item.text} className='flex-row items-center gap-[10px]'>
              <Ionicons name={item.icon} size={18} color={Colors.primary} />
              <ThemedText size='small'>{item.text}</ThemedText>
            </View>
          ))}
        </View>
      </View>
      <View className='mt-[24px]'>
        {joining ? <ActivityIndicator color={Colors.primary} size='large' /> : (
          <PrimaryButton title={audioOnly ? 'Join voice consultation' : 'Join video consultation'} onPress={joinCall} />
        )}
      </View>
    </View>
  )
}

export default ProviderVideoConsultationLobby
