package com.duelmasters.backend.model

import kotlinx.serialization.Serializable

// ---------------------------------------------------------------------------
// Wire DTOs for the forgot-password flow (email → userId+OTP → new password)
// ---------------------------------------------------------------------------

@Serializable
data class ForgotPasswordRequest(
    val email: String,
)

@Serializable
data class ForgotPasswordResponse(
    val sent: Boolean,
)

@Serializable
data class VerifyOtpRequest(
    val userId: String,
    val otp: String,
)

@Serializable
data class VerifyOtpResponse(
    val token: String,
)

@Serializable
data class ResetPasswordRequest(
    val newPassword: String,
)
