package com.localskincare.data.repository

import com.localskincare.data.remote.ApiException
import com.localskincare.data.remote.InitiateChapaRequestDto
import com.localskincare.data.remote.PaymentApi
import com.localskincare.data.remote.SimulatedCompleteResponseDto
import com.localskincare.data.remote.SimulatedInitiateResponseDto
import com.localskincare.data.remote.SubmitBankTransferRequestDto
import com.localskincare.data.remote.toModel
import com.localskincare.models.BankAccountInfo
import com.localskincare.models.ChapaInitiateInfo
import com.localskincare.models.ChapaMethodInfo
import com.localskincare.models.ChapaOptions
import com.localskincare.models.ChapaVerifyInfo
import com.localskincare.models.PaymentInfo

/** A receipt image chosen on the device, ready to upload. */
class ReceiptFile(
    val fileName: String,
    val contentType: String,
    val bytes: ByteArray,
) {
    val sizeBytes: Int get() = bytes.size
}

/** Customer payments: bank transfer, receipt upload and the simulated demo flow. */
class PaymentRepository(
    private val api: PaymentApi,
    private val authRepository: AuthRepository,
) {
    suspend fun bankAccounts(): List<BankAccountInfo> = handleApi {
        api.bankAccounts().bankAccounts.map { it.toModel() }
    }

    suspend fun submitBankTransfer(
        orderId: Int,
        bankName: String,
        transactionReference: String,
    ): PaymentInfo = handleApi {
        api.submitBankTransfer(
            SubmitBankTransferRequestDto(
                orderId = orderId,
                bankName = bankName.trim(),
                transactionReference = transactionReference.trim(),
            ),
        ).payment.toModel()
    }

    suspend fun uploadReceipt(paymentId: Int, receipt: ReceiptFile): PaymentInfo = handleApi {
        api.uploadReceipt(
            paymentId = paymentId,
            fileName = receipt.fileName,
            contentType = receipt.contentType,
            bytes = receipt.bytes,
        ).payment.toModel()
    }

    suspend fun initiateSimulated(orderId: Int): SimulatedInitiateResponseDto = handleApi {
        api.initiateSimulated(orderId)
    }

    suspend fun completeSimulated(paymentId: Int, result: String): SimulatedCompleteResponseDto =
        handleApi {
            api.completeSimulated(paymentId, result)
        }

    // ---------- Chapa hosted checkout (test mode) ----------

    suspend fun chapaOptions(): ChapaOptions = handleApi {
        val response = api.chapaMethods()
        ChapaOptions(
            configured = response.configured,
            methods = response.methods.map {
                ChapaMethodInfo(
                    slug = it.slug,
                    name = it.name,
                    logo = it.logo,
                    isMobileMoney = it.isMobileMoney,
                    minAmount = it.minAmount,
                    maxAmount = it.maxAmount,
                )
            },
        )
    }

    /** Starts a Chapa payment for the order. The amount comes from the server. */
    suspend fun initiateChapa(orderId: Int, preferredMethods: List<String>?): ChapaInitiateInfo =
        handleApi {
            val response = api.initiateChapa(
                InitiateChapaRequestDto(
                    orderId = orderId,
                    preferredPaymentMethods = preferredMethods?.takeIf { it.isNotEmpty() },
                ),
            )
            ChapaInitiateInfo(
                payment = response.payment.toModel(),
                checkoutUrl = response.checkoutUrl,
                providerReference = response.providerReference,
                expiresAt = response.expiresAt,
            )
        }

    /** Asks the backend to check the payment with Chapa. This never marks paid locally. */
    suspend fun verifyChapa(paymentId: Int): ChapaVerifyInfo = handleApi {
        val response = api.verifyChapa(paymentId)
        ChapaVerifyInfo(
            outcome = response.outcome,
            issueType = response.issueType,
            reason = response.reason,
            payment = response.payment.toModel(),
            orderStatus = response.order?.status,
        )
    }

    /** Cancels a pending Chapa attempt so the customer can try again or choose another method. */
    suspend fun cancelChapa(paymentId: Int): PaymentInfo = handleApi {
        api.cancelChapa(paymentId).payment.toModel()
    }

    private suspend fun <T> handleApi(block: suspend () -> T): T = try {
        block()
    } catch (err: ApiException) {
        authRepository.handleApiFailure(err)
        throw err
    }
}
