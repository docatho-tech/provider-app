import ThemedText from '@/components/common/ThemedText'
import { ScreenHeader } from '@/components/layout/Headers'
import { Card, CardRow, CardSection } from '@/components/ui/Card'
import {
  ActionButton,
  Avatar,
  Chip,
  CircleIcon,
  CountdownBanner,
  StickyFooter,
} from '@/components/ui/Primitives'
import { API_ENDPOINTS } from '@/constants/APIEndpoints'
import { Colors } from '@/constants/Colors'
import useAxios from '@/hooks/useAxios'
import useCustomSafeAreaInsets from '@/hooks/useCustomSafeAreaInsets'
import { ProviderAppointment } from '@/interfaces/healthcare'
import { appointmentModeLabel, canJoinVideo, isOnline } from '@/utils/appointmentUi'
import { getFormattedPrice } from '@/utils/base'
import { countdownLabel, dayLabel, patientMeta, slotLabel, timeLabel } from '@/utils/schedule'
import { useNow } from '@/hooks/useNow'
import Feather from '@expo/vector-icons/Feather'
import { Ionicons } from '@expo/vector-icons'
import { RelativePathString, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, View } from 'react-native'
import Toast from 'react-native-toast-message'
import { replaceUrlParams } from '@/utils/base'

const STATUS_TOAST: Record<string, string> = {
  rejected: 'Appointment rejected',
  confirmed: 'Appointment accepted',
  completed: 'Appointment completed',
  cancelled: 'Appointment cancelled',
  no_show: 'Marked as no show',
}

/**
 * One appointment, in whichever of its three states it is in.
 *
 * The states differ in two places only — the banner above the cards and the
 * buttons below them — so they are branches inside one screen rather than three
 * screens. What is in between is the same patient, the same contact details and
 * the same slot however the appointment is going.
 */
const AppointmentDetail = () => {
  const router = useRouter()
  const { bottom } = useCustomSafeAreaInsets()
  const { appointmentId } = useLocalSearchParams<{ appointmentId: string }>()
  const now = useNow()
  const [updating, setUpdating] = useState(false)

  const detailUrl = replaceUrlParams(API_ENDPOINTS.APPOINTMENT_DETAIL, { appointmentId })
  const { requestGET, response: appointment, isLoading } = useAxios<ProviderAppointment & { auto_accept_at?: string | null }>(detailUrl, true)
  const { requestPATCH } = useAxios(API_ENDPOINTS.APPOINTMENTS)

  useEffect(() => { requestGET() }, [appointmentId])

  const updateStatus = async (status: string, cancellationReason?: string) => {
    setUpdating(true)
    const res = await requestPATCH({
      appointment_id: Number(appointmentId),
      status,
      ...(cancellationReason ? { cancellation_reason: cancellationReason } : {}),
    })
    setUpdating(false)
    if (res.status === 200) {
      Toast.show({ type: 'success', text1: STATUS_TOAST[status] ?? 'Appointment updated' })
      requestGET()
      return
    }
    // Without this the footer just stops: the button settles and nothing moves,
    // which reads as "it worked".
    Toast.show({ type: 'error', text1: 'Could not update the appointment', text2: 'Please try again.' })
  }

  // Completing is what pays the doctor and lets the patient rate, and it cannot
  // be undone from the app, so it asks first.
  const confirmCompleted = () => Alert.alert(
    'Mark as completed?',
    'Only do this once you have seen the patient. This closes the appointment.',
    [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Mark completed', onPress: () => updateStatus('completed') },
    ],
  )

  // A no-show has its own status: the two differ on whether the patient is owed
  // their money back, and reconciliation cannot tell them apart from a reason
  // string. The reason is still sent, because it is what the patient is shown.
  const confirmCancel = () => Alert.alert(
    'Cancel this appointment?',
    'The patient is told straight away. This cannot be undone from the app.',
    [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Patient did not show',
        onPress: () => updateStatus('no_show', 'Patient did not show up'),
      },
      {
        text: 'I cannot take it',
        style: 'destructive',
        onPress: () => updateStatus('cancelled', 'Cancelled by doctor'),
      },
    ],
  )

  if (isLoading && !appointment) {
    return (
      <View className='flex-1 bg-page'>
        <ScreenHeader title='Appointment' />
        <ActivityIndicator className='mt-[40px]' color={Colors.primary} />
      </View>
    )
  }
  if (!appointment) {
    return (
      <View className='flex-1 bg-page'>
        <ScreenHeader title='Appointment' />
        <ThemedText className='text-center mt-[40px]' style={{ color: Colors.mutedTextColor }}>
          Could not load this appointment.
        </ThemedText>
      </View>
    )
  }

  const meta = patientMeta(appointment.patient_age, appointment.patient_gender)
  const isPending = appointment.status === 'pending'
  const waiting = appointment.status === 'in_progress'
  const joinable = canJoinVideo(appointment)
  // `now` ticks, so both countdowns re-render rather than freezing at whatever
  // they read when the screen opened.
  const startsIn = countdownLabel(appointment.scheduled_at)
  const autoAcceptIn = appointment.auto_accept_at ? countdownLabel(appointment.auto_accept_at, 'in') : null
  void now

  const title = meta ? `${appointment.patient_name || 'Patient'} - ${meta.split(' • ')[0]}` : (appointment.patient_name || 'Patient')

  const call = () => appointment.patient_phone && Linking.openURL(`tel:${appointment.patient_phone}`)
  const navigate = () => appointment.patient_address
    && Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(appointment.patient_address)}`)

  // The prescription is the last step of a consultation, so it appears once one
  // is under way and stays afterwards — a doctor who hung up without writing it
  // still has to be able to.
  const consulted = appointment.status === 'in_progress' || appointment.status === 'completed'

  // Nothing closes an in-clinic visit or a home visit on its own: ending the
  // video call is the only automatic completion and neither has one, so without
  // this button they sit `confirmed` forever — no earnings line, and the patient
  // can never rate.
  const needsManualClose = !isOnline(appointment.consultation_mode)
    && (appointment.status === 'confirmed' || appointment.status === 'in_progress')
  // Pending already has Reject in the footer, and nothing closed is cancellable.
  const cancellable = appointment.status === 'confirmed' || appointment.status === 'in_progress'
  const openChat = () => router.push({
    pathname: '/appointments/[appointmentId]/chat' as RelativePathString,
    params: { appointmentId: String(appointment.id), patientName: appointment.patient_name || 'Patient' },
  })
  const openPrescription = () => router.push({
    pathname: '/appointments/[appointmentId]/prescription' as RelativePathString,
    params: { appointmentId: String(appointment.id) },
  })

  /*
   * One consultation, one 100ms room: both call buttons and the footer land on
   * the same lobby, and `mode` only tells it which call the doctor asked for.
   * Gated on `joinable` for the same reason the footer is — the token endpoint
   * refuses an unpaid or out-of-window appointment, so an always-visible call
   * icon would just be a button that errors.
   */
  const startCall = (mode: 'audio' | 'video') => router.push({
    pathname: '/appointments/[appointmentId]/video' as RelativePathString,
    params: {
      appointmentId: String(appointment.id),
      patientName: appointment.patient_name || 'Patient',
      scheduledAt: appointment.scheduled_at,
      mode,
    },
  })

  return (
    <View className='flex-1 bg-page'>
      <ScreenHeader
        title={title}
        backButtonRoute='/appointments'
        right={joinable ? (
          <View className='flex-row items-center gap-x-[16px]'>
            <Pressable hitSlop={10} onPress={() => startCall('audio')} accessibilityLabel='Start voice call'>
              <Ionicons name='call' size={21} color={Colors.primary} />
            </Pressable>
            <Pressable hitSlop={10} onPress={() => startCall('video')} accessibilityLabel='Start video call'>
              <Ionicons name='videocam' size={23} color={Colors.primary} />
            </Pressable>
          </View>
        ) : undefined}
      />

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 16 }}>
        {isPending && autoAcceptIn ? (
          <CountdownBanner text={`Consultation get auto accept ${autoAcceptIn}`} />
        ) : null}

        <Card>
          <CardRow first>
            <View className='flex-row items-start justify-between'>
              <View className='flex-1 pr-[12px]'>
                <ThemedText size='subheading' className='font-bold'>{appointment.patient_name || 'Patient'}</ThemedText>
                {meta ? (
                  <ThemedText size='small' className='mt-[6px]' style={{ color: Colors.secondaryTextColor }}>{meta}</ThemedText>
                ) : null}
              </View>
              <Avatar uri={appointment.patient_photo} name={appointment.patient_name} size={58} radius={10} />
            </View>
          </CardRow>

          <CardRow>
            <ThemedText size='small' className='font-semibold'>Appointment date</ThemedText>
            <ThemedText size='small' className='mt-[6px]' style={{ color: Colors.secondaryTextColor }}>
              {slotLabel(appointment.scheduled_at)}
            </ThemedText>
          </CardRow>

          <CardRow>
            <View className='flex-row items-center justify-between gap-x-[12px]'>
              <Chip
                tone='primarySoft'
                label={appointmentModeLabel(appointment.consultation_mode)}
                icon={<Feather name={isOnline(appointment.consultation_mode) ? 'video' : 'home'} size={14} color={Colors.primary} />}
              />
              <ThemedText size='small' className='flex-1 text-right' style={{ color: Colors.mutedTextColor }} numberOfLines={1}>
                {waiting ? 'Waiting in session' : startsIn ?? 'Starting now'}
              </ThemedText>
            </View>
          </CardRow>
        </Card>

        <Card>
          <CardSection
            icon={<Feather name='phone' size={15} color={Colors.primaryTextColor} />}
            title='Contact details'
          />
          <CardRow first>
            <ContactLine
              label='Phone'
              value={appointment.patient_phone || 'Not provided'}
              icon={<Feather name='phone' size={16} color={Colors.primary} />}
              onPress={appointment.patient_phone ? call : undefined}
            />
          </CardRow>
          <CardRow>
            <ContactLine
              label='Location'
              value={appointment.patient_address || 'Not provided'}
              icon={<Feather name='navigation' size={16} color={Colors.primary} />}
              onPress={appointment.patient_address ? navigate : undefined}
            />
          </CardRow>
          <CardRow>
            <ContactLine
              label='Messages'
              value='Chat about this consultation'
              icon={<Feather name='message-square' size={16} color={Colors.primary} />}
              onPress={openChat}
            />
          </CardRow>
        </Card>

        {appointment.cancellation_reason ? (
          <Card>
            <CardSection
              icon={<Feather name='x-circle' size={15} color={Colors.primaryTextColor} />}
              title={appointment.status === 'no_show' ? 'No show' : 'Cancelled'}
            />
            <CardRow first>
              <ThemedText size='small' style={{ color: Colors.secondaryTextColor }}>
                {appointment.cancellation_reason}
              </ThemedText>
            </CardRow>
          </Card>
        ) : null}

        {isPending ? (
          <Card>
            <CardSection
              icon={<Feather name='credit-card' size={15} color={Colors.primaryTextColor} />}
              title='Payment Summary'
            />
            <CardRow first>
              <MoneyLine label={isOnline(appointment.consultation_mode) ? 'Online Consultation' : 'Clinic Visit'} value={appointment.fee} />
              <View className='mt-[12px]'>
                <MoneyLine label='Platform fee (incl. of GST)' value={appointment.platform_fee} />
              </View>
            </CardRow>
            <CardRow>
              <MoneyLine label='To be paid' value={appointment.total_payable} strong />
            </CardRow>
          </Card>
        ) : null}

        {!isPending && appointment.previous_consultations?.length ? (
          <Card>
            <CardSection
              icon={<Feather name='credit-card' size={15} color={Colors.primaryTextColor} />}
              title='Previous consultations'
            />
            {appointment.previous_consultations.map((consultation, index) => (
              <CardRow key={consultation.id} first={index === 0}>
                <View className='flex-row items-center gap-x-[12px]'>
                  <Avatar uri={consultation.doctor_photo} name={consultation.doctor_name} size={42} radius={8} />
                  <View className='flex-1'>
                    <ThemedText size='subheading' className='font-semibold'>{consultation.doctor_name}</ThemedText>
                    <ThemedText size='small' className='mt-[3px]' style={{ color: Colors.mutedTextColor }}>
                      {consultation.doctor_specialty}
                    </ThemedText>
                  </View>
                  <View className='items-end'>
                    <ThemedText size='small' className='font-semibold'>{dayLabel(consultation.scheduled_at)}</ThemedText>
                    <ThemedText size='small' className='mt-[3px]' style={{ color: Colors.mutedTextColor }}>
                      {timeLabel(consultation.scheduled_at)}
                    </ThemedText>
                  </View>
                </View>
              </CardRow>
            ))}
          </Card>
        ) : null}

        {/* Kept out of the sticky footer on purpose: cancelling sits below the
            appointment, not beside Join Consultation, where a missed tap costs
            the patient their slot. */}
        {cancellable ? (
          <Pressable onPress={confirmCancel} disabled={updating} className='items-center py-[12px]'>
            <ThemedText size='small' className='font-semibold' style={{ color: Colors.danger }}>
              Cancel appointment
            </ThemedText>
          </Pressable>
        ) : null}
      </ScrollView>

      <StickyFooter bottomInset={bottom}>
        {isPending ? (
          <>
            <View className='flex-1'>
              <ActionButton title='Reject' tone='danger' loading={updating} onPress={() => updateStatus('rejected')} />
            </View>
            <View className='flex-1'>
              <ActionButton title='Accept' tone='primary' loading={updating} onPress={() => updateStatus('confirmed')} />
            </View>
          </>
        ) : needsManualClose ? (
          <>
            {consulted ? (
              <View className='flex-1'>
                <ActionButton
                  title={appointment.prescription ? 'View Prescription' : 'Write Prescription'}
                  tone='outlinePrimary'
                  onPress={openPrescription}
                />
              </View>
            ) : null}
            <View className='flex-1'>
              <ActionButton title='Mark completed' tone='primary' loading={updating} onPress={confirmCompleted} />
            </View>
          </>
        ) : consulted ? (
          <>
            <View className='flex-1'>
              <ActionButton
                title={appointment.prescription ? 'View Prescription' : 'Write Prescription'}
                tone={joinable ? 'outlinePrimary' : 'primary'}
                onPress={openPrescription}
              />
            </View>
            {joinable ? (
              <View className='flex-1'>
                <ActionButton title='Join Consultation' tone='primary' onPress={() => startCall('video')} />
              </View>
            ) : null}
          </>
        ) : joinable ? (
          <View className='flex-1'>
            <ActionButton title='Join Consultation' tone='primary' onPress={() => startCall('video')} />
          </View>
        ) : (
          <View className='flex-1'>
            {/* Accepted but not yet open: the button stays, greyed, showing the
                wait — removing it would leave the doctor with no sign that this
                is where they will join from. */}
            <ActionButton title={startsIn ? `Starts ${startsIn.replace('starts ', '')}` : 'Starting now'} tone='disabled' />
          </View>
        )}
      </StickyFooter>
    </View>
  )
}

const ContactLine = ({ label, value, icon, onPress }: {
  label: string
  value: string
  icon: React.ReactNode
  onPress?: () => void
}) => (
  <View className='flex-row items-center justify-between gap-x-[12px]'>
    <View className='flex-1'>
      <ThemedText size='small' style={{ color: Colors.mutedTextColor }}>{label}</ThemedText>
      <ThemedText size='subheading' className='font-semibold mt-[4px]'>{value}</ThemedText>
    </View>
    <Pressable onPress={onPress} disabled={!onPress} style={!onPress ? { opacity: 0.4 } : undefined}>
      <CircleIcon size={42}>{icon}</CircleIcon>
    </Pressable>
  </View>
)

const MoneyLine = ({ label, value, strong = false }: { label: string; value?: string; strong?: boolean }) => (
  <View className='flex-row items-center justify-between'>
    <ThemedText size='subheading' className={strong ? 'font-semibold' : ''} style={strong ? undefined : { color: Colors.secondaryTextColor }}>
      {label}
    </ThemedText>
    <ThemedText size='subheading' className={strong ? 'font-semibold' : ''}>
      {getFormattedPrice(Number(value ?? 0))}
    </ThemedText>
  </View>
)

export default AppointmentDetail
