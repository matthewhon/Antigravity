package com.pastoralcaremessaging

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Handles Decline and Hang-Up actions from incoming/ongoing call notifications
 * via PendingIntent.getBroadcast(), avoiding Android 12+ BackgroundServiceStartNotAllowedException.
 */
class VoipCallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        val callSid = intent.getStringExtra(VoiceCallCoordinator.EXTRA_CALL_SID)
        when (action) {
            VoiceCallCoordinator.ACTION_DECLINE_CALL -> {
                VoiceConnectionService.declineFromNotification(context, callSid)
            }
            VoiceCallCoordinator.ACTION_END_CALL -> {
                VoiceConnectionService.endFromNotification(context, callSid)
            }
        }
    }
}
