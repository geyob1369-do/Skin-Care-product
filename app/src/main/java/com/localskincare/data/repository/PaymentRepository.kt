package com.localskincare.data.repository

import com.localskincare.data.remote.ApiException
import com.localskincare.data.remote.PaymentApi
import com.localskincare.data.remote.SimulatedCompleteResponseDto
import com.localskincare.data.remote.SimulatedInitiateResponseDto
import com.localskincare.data.remote.SubmitBankTransferRequestDto
import com.localskincare.data.remote.toModel
import com.localskincare.models.BankAccountInfo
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

    private suspend fun <T> handleApi(block: suspend () -> T): T = try {
        block()
    } catch (err: ApiException) {
        authRepository.handleApiFailure(err)
        throw err
    }
}
