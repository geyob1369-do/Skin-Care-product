package com.localskincare.presentation.payment

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.data.repository.ReceiptFile
import com.localskincare.data.repository.SessionState
import com.localskincare.models.BankAccountInfo
import com.localskincare.models.ChapaMethodInfo
import com.localskincare.models.OrderDetail
import com.localskincare.models.PaymentInfo
import com.localskincare.presentation.orders.OrderStatusBadge
import com.localskincare.presentation.orders.orderStatusLabel
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenFrame
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.formatting.formatEtb
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val ALLOWED_RECEIPT_TYPES = mapOf(
    "image/jpeg" to "jpg",
    "image/png" to "png",
    "image/webp" to "webp",
)

private fun readReceipt(context: Context, uri: Uri): Result<ReceiptFile> = runCatching {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri)?.lowercase()?.let { if (it == "image/jpg") "image/jpeg" else it }
    val extension = mime?.let { ALLOWED_RECEIPT_TYPES[it] }
        ?: error("Receipt must be a JPEG, PNG or WebP image.")
    val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
        ?: error("Could not read the selected image.")
    if (bytes.isEmpty()) error("The selected image is empty.")
    if (bytes.size > MAX_RECEIPT_BYTES) error("Receipt must be 5 MB or smaller.")
    ReceiptFile(fileName = "receipt.$extension", contentType = mime!!, bytes = bytes)
}

@Composable
fun PaymentScreen(
    viewModel: PaymentViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onDone: () -> Unit,
) {
    val session by viewModel.session.collectAsState()
    val state by viewModel.state.collectAsState()
    val isSignedIn = session is SessionState.SignedIn
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()

    val pickReceipt = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri ->
        if (uri != null) {
            coroutineScope.launch {
                val result = withContext(Dispatchers.IO) { readReceipt(context, uri) }
                result.fold(
                    onSuccess = viewModel::onReceiptPicked,
                    onFailure = {
                        viewModel.onReceiptError(
                            it.message ?: "Could not read the selected image.",
                        )
                    },
                )
            }
        }
    }
    val chooseReceipt: () -> Unit = { pickReceipt.launch("image/*") }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (isSignedIn) viewModel.onScreenResumed()
    }

    // Open the Chapa hosted checkout page in the device browser.
    LaunchedEffect(state.pendingCheckoutUrl) {
        val url = state.pendingCheckoutUrl
        if (url != null) {
            try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
                viewModel.onCheckoutBrowserOpened()
            } catch (_: ActivityNotFoundException) {
                viewModel.onCheckoutBrowserFailed(
                    "No browser app was found. Install a browser, then tap \"Open Chapa checkout page again\".",
                )
            } catch (_: Exception) {
                viewModel.onCheckoutBrowserFailed(
                    "Could not open the browser. Tap \"Open Chapa checkout page again\" to try again.",
                )
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        val order = state.order
        when {
            !isSignedIn -> {
                ScreenFrame {
                    PaymentBackButton(onBack)
                    ScreenHeader(
                        eyebrow = "PAYMENT",
                        title = "Payment",
                        description = "Sign in to pay for this order.",
                    )
                    EmptyStateCard(
                        icon = Icons.Filled.ShoppingCart,
                        title = "Sign in to continue",
                        message = "Sign in or create an account to pay for your order.",
                        actionLabel = "Go to profile",
                        onAction = onSignIn,
                    )
                }
            }
            state.isLoading && order == null -> {
                ScreenFrame {
                    PaymentBackButton(onBack)
                    LoadingStateCard("Loading payment details...")
                }
            }
            state.notFound -> {
                ScreenFrame {
                    PaymentBackButton(onBack)
                    ScreenHeader(
                        eyebrow = "PAYMENT",
                        title = "Payment",
                        description = "This order is not available.",
                    )
                    EmptyStateCard(
                        icon = Icons.Filled.Warning,
                        title = "Order not found",
                        message = "This order does not exist or belongs to another account.",
                        actionLabel = "Go back",
                        onAction = onBack,
                    )
                }
            }
            state.error != null && order == null -> {
                ScreenFrame {
                    PaymentBackButton(onBack)
                    ScreenHeader(
                        eyebrow = "PAYMENT",
                        title = "Payment",
                        description = "We could not load this order.",
                    )
                    ErrorStateCard(
                        message = state.error.orEmpty(),
                        onRetry = viewModel::load,
                    )
                }
            }
            order != null -> {
                ScreenFrame {
                    PaymentBackButton(onBack)
                    ScreenHeader(
                        eyebrow = "ORDER ${order.orderReference}",
                        title = "Payment",
                        description = "Amount due ${formatEtb(order.total)}",
                    )
                    when {
                        state.chapaOutcome != null -> {
                            ChapaResultCard(
                                outcome = state.chapaOutcome.orEmpty(),
                                message = state.chapaMessage.orEmpty(),
                                order = order,
                                onRetry = viewModel::dismissChapaResult,
                                onDone = onDone,
                            )
                        }
                        state.chapaPayment != null -> {
                            ChapaCheckoutCard(
                                payment = state.chapaPayment!!,
                                state = state,
                                onOpenCheckout = viewModel::reopenChapaCheckout,
                                onVerify = viewModel::verifyChapaPayment,
                                onCancel = viewModel::cancelChapaPayment,
                                onDone = onDone,
                            )
                        }
                        state.simulatedOutcome != null -> {
                            SimulatedResultCard(
                                outcome = state.simulatedOutcome.orEmpty(),
                                message = state.simulatedMessage.orEmpty(),
                                order = order,
                                onRetry = viewModel::clearSimulatedResult,
                                onDone = onDone,
                            )
                        }
                        state.simulatedPaymentId != null -> {
                            SimulatedTerminalCard(
                                order = order,
                                notice = state.simulatedNotice.orEmpty(),
                                isBusy = state.isCompletingSimulated,
                                message = state.simulatedMessage,
                                onSuccess = { viewModel.completeSimulatedPayment("success") },
                                onFailure = { viewModel.completeSimulatedPayment("failure") },
                                onCancel = viewModel::clearSimulatedResult,
                            )
                        }
                        else -> {
                            val activePayment = state.activePayment
                            when {
                                activePayment != null && activePayment.isChapaPending -> {
                                    ChapaPendingCard(
                                        payment = activePayment,
                                        state = state,
                                        onVerify = viewModel::verifyChapaPayment,
                                        onCancel = viewModel::cancelChapaPayment,
                                        onDone = onDone,
                                    )
                                }
                                order.canPay -> PaymentMethods(
                                    state = state,
                                    order = order,
                                    onStartChapa = viewModel::startChapaPayment,
                                    onSelectChapaMethod = viewModel::selectChapaMethod,
                                    onRetryChapa = viewModel::loadChapaOptions,
                                    onStartSimulated = viewModel::startSimulatedPayment,
                                    onSelectBank = viewModel::selectBankAccount,
                                    onReferenceChange = viewModel::onReferenceChange,
                                    onChooseReceipt = chooseReceipt,
                                    onSubmitBankTransfer = viewModel::submitBankTransfer,
                                    onRetryAccounts = viewModel::loadBankAccounts,
                                )
                                activePayment != null && activePayment.needsReceipt -> {
                                    ReceiptUploadCard(
                                        payment = activePayment,
                                        state = state,
                                        onChooseReceipt = chooseReceipt,
                                        onUpload = {
                                            viewModel.uploadReceiptForPayment(activePayment.id)
                                        },
                                        onRefresh = viewModel::refreshOrder,
                                        onDone = onDone,
                                    )
                                }
                                activePayment != null && activePayment.isUnderReview -> {
                                    ReviewPendingCard(
                                        payment = activePayment,
                                        onRefresh = viewModel::refreshOrder,
                                        onDone = onDone,
                                    )
                                }
                                activePayment != null && activePayment.status == "paid" -> {
                                    PaidCard(payment = activePayment, onDone = onDone)
                                }
                                else -> {
                                    NotPayableCard(order = order, onDone = onDone)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PaymentBackButton(onBack: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) {
            Icon(
                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = "Go back",
                tint = MaterialTheme.colorScheme.primary,
            )
        }
        Text(
            text = "Back to order",
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onBackground,
        )
    }
}

@Composable
private fun InfoBanner(text: String, warning: Boolean = false) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = if (warning) {
            MaterialTheme.colorScheme.tertiary.copy(alpha = 0.12f)
        } else {
            MaterialTheme.colorScheme.primaryContainer
        },
    ) {
        Row(
            modifier = Modifier.padding(LocalSkincareSpacing.medium),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Icon(
                imageVector = if (warning) Icons.Filled.Warning else Icons.Filled.Info,
                contentDescription = null,
                tint = if (warning) {
                    MaterialTheme.colorScheme.tertiary
                } else {
                    MaterialTheme.colorScheme.primary
                },
                modifier = Modifier.size(18.dp),
            )
            Text(
                text = text,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun SectionCard(
    title: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(
            modifier = Modifier.padding(LocalSkincareSpacing.medium),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (title != null) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.tertiary,
                )
            }
            content()
        }
    }
}

@Composable
private fun ErrorSurface(message: String) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.errorContainer,
    ) {
        Text(
            text = message,
            modifier = Modifier.padding(LocalSkincareSpacing.medium),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onErrorContainer,
        )
    }
}

@Composable
private fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
    busy: Boolean = false,
    busyText: String = text,
) {
    Button(
        onClick = onClick,
        enabled = enabled && !busy,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = MaterialTheme.colorScheme.primary,
        ),
    ) {
        if (busy) {
            CircularProgressIndicator(
                modifier = Modifier.size(16.dp),
                color = MaterialTheme.colorScheme.onPrimary,
                strokeWidth = 2.dp,
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(busyText)
        } else {
            Text(text)
        }
    }
}

@Composable
private fun PaymentMethods(
    state: PaymentUiState,
    order: OrderDetail,
    onStartChapa: () -> Unit,
    onSelectChapaMethod: (String) -> Unit,
    onRetryChapa: () -> Unit,
    onStartSimulated: () -> Unit,
    onSelectBank: (Int) -> Unit,
    onReferenceChange: (String) -> Unit,
    onChooseReceipt: () -> Unit,
    onSubmitBankTransfer: () -> Unit,
    onRetryAccounts: () -> Unit,
) {
    InfoBanner(
        text = "ONLINE PAYMENT: Chapa runs in test mode only. Amounts are in ETB and no real money moves. The simulated payment is an academic demonstration that contacts no bank or gateway.",
        warning = true,
    )

    SectionCard(title = "OPTION 1 · CHAPA ONLINE PAYMENT (TEST MODE)") {
        Text(
            text = "Pay with Telebirr or another method enabled in Chapa. The payment page opens in your browser. This build uses Chapa test mode only.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        when {
            state.isLoadingChapaOptions && state.chapaOptions.isEmpty() -> {
                Text(
                    text = "Loading Chapa payment methods...",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            !state.chapaConfigured && !state.isLoadingChapaOptions && state.chapaOptionsError == null -> {
                Text(
                    text = "Chapa online payment is not set up on the server. Use bank transfer or the simulated payment for now.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            state.chapaOptionsError != null && state.chapaOptions.isEmpty() -> {
                ErrorSurface(message = state.chapaOptionsError)
                OutlinedButton(
                    onClick = onRetryChapa,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.primary,
                    ),
                ) {
                    Text("Try again")
                }
            }
            else -> {
                if (state.chapaOptions.isNotEmpty()) {
                    Text(
                        text = "Choose a method (optional). Chapa shows every enabled method on its checkout page.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    state.chapaOptions.forEach { method ->
                        ChapaMethodChip(
                            method = method,
                            selected = state.selectedChapaMethod == method.slug,
                            onClick = { onSelectChapaMethod(method.slug) },
                        )
                    }
                }
                if (state.chapaError != null) {
                    ErrorSurface(message = state.chapaError)
                }
                if (state.chapaOptionsError != null) {
                    ErrorSurface(message = state.chapaOptionsError)
                }
                if (state.chapaMessage != null && state.chapaOutcome == null) {
                    Text(
                        text = state.chapaMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                PrimaryButton(
                    text = "Pay with Chapa",
                    onClick = onStartChapa,
                    busy = state.isStartingChapa,
                    busyText = "Starting Chapa...",
                )
                Text(
                    text = "Amount: ${formatEtb(order.total)} · Test mode · ETB",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }

    SectionCard(title = "OPTION 2 · SIMULATED ONLINE PAYMENT (DEMO)") {
        Text(
            text = "Try the complete payment flow safely. On the next screen you choose if the simulated payment succeeds or fails.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Text(
            text = "Amount: ${formatEtb(order.total)} · Label: SIMULATED PAYMENT (DEMO)",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        PrimaryButton(
            text = "Continue to simulated payment",
            onClick = onStartSimulated,
            busy = state.isStartingSimulated,
            busyText = "Starting...",
        )
        if (state.simulatedMessage != null && state.simulatedOutcome == null) {
            ErrorSurface(message = state.simulatedMessage)
        }
    }

    SectionCard(title = "OPTION 3 · BANK TRANSFER + RECEIPT UPLOAD") {
        Text(
            text = "Transfer the total to one of the demonstration bank accounts below, then submit the transfer reference and a photo of your receipt. The store reviews it by hand.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )

        when {
            state.isLoadingAccounts && state.bankAccounts.isEmpty() -> {
                Text(
                    text = "Loading bank accounts...",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            state.accountsError != null && state.bankAccounts.isEmpty() -> {
                ErrorSurface(message = state.accountsError)
                OutlinedButton(
                    onClick = onRetryAccounts,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.primary,
                    ),
                ) {
                    Text("Try again")
                }
            }
            state.bankAccounts.isEmpty() -> {
                Text(
                    text = "No bank accounts are available right now. Please try again later.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            else -> {
                state.bankAccounts.forEach { account ->
                    BankAccountOption(
                        account = account,
                        selected = state.selectedBankAccountId == account.id,
                        onClick = { onSelectBank(account.id) },
                    )
                }
                if (state.bankError != null) {
                    Text(
                        text = state.bankError,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }

                OutlinedTextField(
                    value = state.transactionReference,
                    onValueChange = onReferenceChange,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Transfer reference") },
                    singleLine = true,
                    isError = state.referenceError != null,
                    supportingText = {
                        Text(
                            text = state.referenceError
                                ?: "Use the reference from your bank receipt (often your order reference).",
                        )
                    },
                    shape = RoundedCornerShape(16.dp),
                    keyboardOptions = KeyboardOptions.Default,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                    ),
                )

                ReceiptPicker(
                    receipt = state.receipt,
                    error = state.receiptError,
                    onChooseReceipt = onChooseReceipt,
                )

                if (state.transferError != null) {
                    ErrorSurface(message = state.transferError)
                }
                if (state.transferMessage != null) {
                    Text(
                        text = state.transferMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }

                PrimaryButton(
                    text = "Submit bank transfer",
                    onClick = onSubmitBankTransfer,
                    enabled = state.bankAccounts.isNotEmpty(),
                    busy = state.isSubmittingTransfer,
                    busyText = "Submitting...",
                )
            }
        }
    }
}

@Composable
private fun ChapaMethodChip(
    method: ChapaMethodInfo,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(16.dp),
        color = if (selected) {
            MaterialTheme.colorScheme.primaryContainer
        } else {
            MaterialTheme.colorScheme.surface
        },
        border = BorderStroke(
            1.dp,
            if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
        ),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = method.name,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                val detail = buildString {
                    if (method.isMobileMoney) append("Mobile money")
                    if (method.minAmount != null || method.maxAmount != null) {
                        if (isNotEmpty()) append(" · ")
                        append("Limit ")
                        append(method.minAmount?.let { formatEtb(it) } ?: "-")
                        append(" to ")
                        append(method.maxAmount?.let { formatEtb(it) } ?: "-")
                    }
                }
                if (detail.isNotBlank()) {
                    Text(
                        text = detail,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (selected) {
                Icon(
                    imageVector = Icons.Filled.CheckCircle,
                    contentDescription = "Selected",
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

@Composable
private fun ChapaCheckoutCard(
    payment: PaymentInfo,
    state: PaymentUiState,
    onOpenCheckout: () -> Unit,
    onVerify: () -> Unit,
    onCancel: () -> Unit,
    onDone: () -> Unit,
) {
    InfoBanner(text = "CHAPA (TEST MODE): complete the payment in the browser that opened. When you come back, the app asks the server to check the payment with Chapa. No real money moves in test mode.")
    PaymentSummaryCard(payment = payment)
    SectionCard(title = "CHAPA CHECKOUT") {
        if (state.chapaMessage != null && state.chapaOutcome == null) {
            Text(
                text = state.chapaMessage,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (state.chapaError != null) {
            ErrorSurface(message = state.chapaError)
        }
        PrimaryButton(
            text = "I have finished - check payment status",
            onClick = onVerify,
            enabled = !state.isCancellingChapa,
            busy = state.isVerifyingChapa,
            busyText = "Checking with Chapa...",
        )
        OutlinedButton(
            onClick = onOpenCheckout,
            enabled = !state.isVerifyingChapa && !state.isCancellingChapa && !state.chapaCheckoutUrl.isNullOrBlank(),
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = MaterialTheme.colorScheme.primary,
            ),
        ) {
            Text("Open Chapa checkout page again")
        }
        TextButton(
            onClick = onCancel,
            enabled = !state.isVerifyingChapa && !state.isCancellingChapa,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text(
                text = if (state.isCancellingChapa) "Cancelling..." else "Cancel this payment attempt",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        TextButton(
            onClick = onDone,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text("Back to order", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ChapaPendingCard(
    payment: PaymentInfo,
    state: PaymentUiState,
    onVerify: () -> Unit,
    onCancel: () -> Unit,
    onDone: () -> Unit,
) {
    InfoBanner(text = "CHAPA (TEST MODE): a payment with Chapa is not confirmed yet. If you paid, check the status. If you closed the browser, cancel this attempt and start again.")
    PaymentSummaryCard(payment = payment)
    SectionCard(title = "CHAPA PAYMENT PENDING") {
        if (state.chapaMessage != null && state.chapaOutcome == null) {
            Text(
                text = state.chapaMessage,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (state.chapaError != null) {
            ErrorSurface(message = state.chapaError)
        }
        PrimaryButton(
            text = "I have finished - check payment status",
            onClick = onVerify,
            enabled = !state.isCancellingChapa,
            busy = state.isVerifyingChapa,
            busyText = "Checking with Chapa...",
        )
        TextButton(
            onClick = onCancel,
            enabled = !state.isVerifyingChapa && !state.isCancellingChapa,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text(
                text = if (state.isCancellingChapa) "Cancelling..." else "Cancel this payment attempt",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        TextButton(
            onClick = onDone,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text("Back to order", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ChapaResultCard(
    outcome: String,
    message: String,
    order: OrderDetail,
    onRetry: () -> Unit,
    onDone: () -> Unit,
) {
    val success = outcome == "paid" || outcome == "already_processed"
    val retryable = outcome == "failed" || outcome == "cancelled" || outcome == "not_pending"
    val title = when (outcome) {
        "paid", "already_processed" -> "Payment successful"
        "failed" -> "Payment failed"
        "cancelled" -> "Payment cancelled"
        "not_pending" -> "Payment attempt closed"
        else -> "Payment needs review"
    }
    SectionCard {
        Icon(
            imageVector = if (success) Icons.Filled.CheckCircle else Icons.Filled.Warning,
            contentDescription = null,
            tint = if (success) Color(0xFF2E6B3E) else MaterialTheme.colorScheme.tertiary,
            modifier = Modifier.size(40.dp),
        )
        Text(
            text = title,
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = "Order ${order.orderReference} · ${formatEtb(order.total)} · CHAPA (TEST MODE)",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (success) {
            PrimaryButton(text = "View order", onClick = onDone)
        } else if (retryable) {
            PrimaryButton(text = "Try another payment method", onClick = onRetry)
            OutlinedButton(
                onClick = onDone,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                Text("Back to order")
            }
        } else {
            PrimaryButton(text = "Back to order", onClick = onDone)
        }
    }
}

@Composable
private fun BankAccountOption(
    account: BankAccountInfo,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(16.dp),
        color = if (selected) {
            MaterialTheme.colorScheme.primaryContainer
        } else {
            MaterialTheme.colorScheme.surface
        },
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.outline
            },
        ),
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = account.bankName,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f),
                )
                if (selected) {
                    Text(
                        text = "Selected",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
            Text(
                text = "Account holder: ${account.accountHolderName}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = "Account number: ${account.accountNumber}",
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.primary,
            )
            account.instructions
                ?.takeIf { it.isNotBlank() }
                ?.let { instructions ->
                    Text(
                        text = instructions,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
        }
    }
}

@Composable
private fun ReceiptPicker(
    receipt: ReceiptFile?,
    error: String?,
    onChooseReceipt: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedButton(
            onClick = onChooseReceipt,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(
                1.dp,
                if (error != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
            ),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = if (error != null) {
                    MaterialTheme.colorScheme.error
                } else {
                    MaterialTheme.colorScheme.primary
                },
            ),
        ) {
            Text(
                if (receipt == null) "Choose receipt image" else "Change receipt image",
            )
        }
        if (receipt != null) {
            Text(
                text = "${receipt.fileName} · ${"%.1f".format(receipt.sizeBytes / 1024.0)} KB selected",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary,
            )
        } else {
            Text(
                text = "JPEG, PNG or WebP image. Maximum size 5 MB. Receipts are private to you and the store.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (error != null) {
            Text(
                text = error,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
    }
}

@Composable
private fun SimulatedTerminalCard(
    order: OrderDetail,
    notice: String,
    isBusy: Boolean,
    message: String?,
    onSuccess: () -> Unit,
    onFailure: () -> Unit,
    onCancel: () -> Unit,
) {
    InfoBanner(text = notice.ifBlank {
        "SIMULATED PAYMENT — academic demonstration only. No real money is transferred."
    }, warning = true)

    SectionCard(title = "SIMULATED PAYMENT TERMINAL (DEMO)") {
        Text(
            text = "This is not a real payment terminal. No bank or gateway is contacted. Choose the result you want to test.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Order",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                text = order.orderReference,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Amount",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                text = formatEtb(order.total),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
            )
        }
        if (message != null) {
            ErrorSurface(message = message)
        }
        PrimaryButton(
            text = "Simulate successful payment",
            onClick = onSuccess,
            busy = isBusy,
            busyText = "Processing...",
        )
        OutlinedButton(
            onClick = onFailure,
            enabled = !isBusy,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.error),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = MaterialTheme.colorScheme.error,
            ),
        ) {
            Text("Simulate failed payment")
        }
        TextButton(
            onClick = onCancel,
            enabled = !isBusy,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        ) {
            Text("Cancel and choose another method", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun SimulatedResultCard(
    outcome: String,
    message: String,
    order: OrderDetail,
    onRetry: () -> Unit,
    onDone: () -> Unit,
) {
    val success = outcome == "paid"
    SectionCard {
        Icon(
            imageVector = if (success) Icons.Filled.CheckCircle else Icons.Filled.Warning,
            contentDescription = null,
            tint = if (success) Color(0xFF2E6B3E) else MaterialTheme.colorScheme.tertiary,
            modifier = Modifier.size(40.dp),
        )
        Text(
            text = if (success) "Simulated payment successful" else "Simulated payment failed",
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = "Order ${order.orderReference} · ${formatEtb(order.total)} · SIMULATED (DEMO)",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (success) {
            PrimaryButton(text = "View order", onClick = onDone)
        } else {
            PrimaryButton(text = "Try again", onClick = onRetry)
            OutlinedButton(
                onClick = onDone,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = MaterialTheme.colorScheme.primary,
                ),
            ) {
                Text("Back to order")
            }
        }
    }
}

@Composable
private fun ReceiptUploadCard(
    payment: PaymentInfo,
    state: PaymentUiState,
    onChooseReceipt: () -> Unit,
    onUpload: () -> Unit,
    onRefresh: () -> Unit,
    onDone: () -> Unit,
) {
    InfoBanner(
        text = "Your bank transfer is recorded, but the store still needs the receipt image before it can review the payment.",
    )
    PaymentSummaryCard(payment = payment)
    SectionCard(title = "UPLOAD RECEIPT") {
        ReceiptPicker(
            receipt = state.receipt,
            error = state.receiptError,
            onChooseReceipt = onChooseReceipt,
        )
        if (state.transferError != null) {
            ErrorSurface(message = state.transferError)
        }
        if (state.transferMessage != null) {
            Text(
                text = state.transferMessage,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary,
            )
        }
        PrimaryButton(
            text = "Upload receipt",
            onClick = onUpload,
            busy = state.isSubmittingTransfer,
            busyText = "Uploading...",
        )
        TextButton(onClick = onRefresh) {
            Text("Refresh payment status", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ReviewPendingCard(
    payment: PaymentInfo,
    onRefresh: () -> Unit,
    onDone: () -> Unit,
) {
    InfoBanner(
        text = "Bank transfer received. The store now checks your receipt by hand. Your order is confirmed as soon as the payment is approved.",
    )
    PaymentSummaryCard(payment = payment)
    PrimaryButton(text = "View order", onClick = onDone)
    OutlinedButton(
        onClick = onRefresh,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
        colors = ButtonDefaults.outlinedButtonColors(
            contentColor = MaterialTheme.colorScheme.primary,
        ),
    ) {
        Text("Refresh payment status")
    }
}

@Composable
private fun PaidCard(
    payment: PaymentInfo,
    onDone: () -> Unit,
) {
    InfoBanner(text = "This order is paid. No further payment is needed.")
    PaymentSummaryCard(payment = payment)
    PrimaryButton(text = "View order", onClick = onDone)
}

@Composable
private fun NotPayableCard(
    order: OrderDetail,
    onDone: () -> Unit,
) {
    SectionCard(title = "PAYMENT NOT REQUIRED") {
        Text(
            text = if (order.status == "cancelled") {
                "This order is cancelled, so no payment is needed."
            } else {
                "This order is not waiting for payment."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        order.payment?.let { payment ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Last payment",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OrderStatusBadge(status = payment.status)
            }
            if (!payment.rejectionReason.isNullOrBlank()) {
                Text(
                    text = "Reason: ${payment.rejectionReason}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
        PrimaryButton(text = "View order", onClick = onDone)
    }
}

@Composable
private fun PaymentSummaryCard(payment: PaymentInfo) {
    SectionCard(title = "PAYMENT DETAILS") {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = if (payment.simulated || payment.provider == "simulated") {
                    "SIMULATED PAYMENT (DEMO)"
                } else if (payment.provider == "chapa") {
                    "CHAPA (TEST MODE)"
                } else if (payment.isBankTransfer) {
                    "Bank transfer"
                } else {
                    "Online payment"
                },
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.tertiary,
            )
            OrderStatusBadge(status = payment.status)
        }
        PaymentDetailRow("Amount", formatEtb(payment.amount))
        payment.bankName?.takeIf { it.isNotBlank() }?.let {
            PaymentDetailRow("Bank", it)
        }
        payment.transactionReference?.takeIf { it.isNotBlank() }?.let {
            PaymentDetailRow("Reference", it)
        }
        payment.providerReference?.takeIf { it.isNotBlank() }?.let {
            PaymentDetailRow("Chapa reference", it)
        }
        if (payment.provider == "chapa") {
            payment.providerPaymentMethod?.takeIf { it.isNotBlank() }?.let {
                PaymentDetailRow("Chapa method", it)
            }
            payment.providerStatus?.takeIf { it.isNotBlank() }?.let {
                PaymentDetailRow("Chapa status", it)
            }
        }
        if (payment.isBankTransfer) {
            PaymentDetailRow(
                "Receipt",
                if (payment.hasReceipt) "Uploaded" else "Not uploaded yet",
            )
        }
        if (!payment.statusMessage.isNullOrBlank()) {
            Text(
                text = payment.statusMessage,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (!payment.rejectionReason.isNullOrBlank()) {
            Text(
                text = "Rejected: ${payment.rejectionReason}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
        Text(
            text = "Payment status: ${orderStatusLabel(payment.status)}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun PaymentDetailRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top,
    ) {
        Text(
            text = label,
            modifier = Modifier.width(110.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = value,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}
