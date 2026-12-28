package com.localskincare.data.remote

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** One binary part for a multipart/form-data upload (for example a receipt). */
class MultipartPart(
    val fieldName: String,
    val fileName: String,
    val contentType: String,
    val bytes: ByteArray,
)

@OptIn(ExperimentalSerializationApi::class)
val ApiJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = false
    isLenient = true
}

inline fun <reified T> encodeJson(value: T): String = ApiJson.encodeToString(value)

/**
 * Small OkHttp wrapper for the Luma Skin Care backend.
 * It adds the bearer token, parses the backend error envelope
 * (`{ "error": { "status", "message" } }`) and turns network failures into
 * [ApiException]s so every caller handles errors the same way.
 */
class ApiClient(
    baseUrl: String,
    private val httpClient: OkHttpClient,
    private val tokenProvider: () -> String?,
) {
    private val rootUrl: HttpUrl = requireNotNull(
        baseUrl.trim().trimEnd('/').plus("/").toHttpUrlOrNull(),
    ) { "API_BASE_URL is not a valid URL." }

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    suspend fun get(path: String, query: Map<String, String?> = emptyMap()): String =
        execute(requestBuilder(path, query).get())

    suspend fun post(path: String, body: String = "{}"): String =
        execute(requestBuilder(path).post(body.toRequestBody(jsonMediaType)))

    suspend fun patch(path: String, body: String): String =
        execute(requestBuilder(path).patch(body.toRequestBody(jsonMediaType)))

    suspend fun delete(path: String): String =
        execute(requestBuilder(path).delete())

    /** Sends multipart/form-data. OkHttp sets the boundary header. */
    suspend fun postMultipart(path: String, parts: List<MultipartPart>): String {
        val body = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .apply {
                parts.forEach { part ->
                    addFormDataPart(
                        part.fieldName,
                        part.fileName,
                        part.bytes.toRequestBody(part.contentType.toMediaType()),
                    )
                }
            }
            .build()
        return execute(requestBuilder(path).post(body))
    }

    private fun requestBuilder(
        path: String,
        query: Map<String, String?> = emptyMap(),
    ): Request.Builder {
        val urlBuilder = rootUrl.newBuilder()
        path.trim('/')
            .split('/')
            .filter { it.isNotEmpty() }
            .forEach { segment -> urlBuilder.addPathSegment(segment) }
        query.forEach { (key, value) ->
            if (!value.isNullOrBlank()) {
                urlBuilder.addQueryParameter(key, value)
            }
        }
        val builder = Request.Builder()
            .url(urlBuilder.build())
            .header("Accept", "application/json")
        tokenProvider()?.let { token ->
            builder.header("Authorization", "Bearer $token")
        }
        return builder
    }

    private suspend fun execute(builder: Request.Builder): String = withContext(Dispatchers.IO) {
        try {
            httpClient.newCall(builder.build()).execute().use { response ->
                val bodyText = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    throw parseError(response.code, bodyText)
                }
                bodyText
            }
        } catch (err: ApiException) {
            throw err
        } catch (_: IOException) {
            throw ApiException(
                status = 0,
                message = "Cannot reach the server. Check your connection and try again.",
            )
        }
    }

    private fun parseError(status: Int, bodyText: String): ApiException {
        var message: String? = null
        var code: String? = null
        try {
            val body = ApiJson.decodeFromString(ApiErrorEnvelope.serializer(), bodyText).error
            message = body.message
            code = body.code
        } catch (_: Exception) {
            // Not a JSON error envelope; use the default message.
        }
        return ApiException(
            status = status,
            message = message?.takeIf { it.isNotBlank() } ?: defaultMessage(status),
            code = code?.takeIf { it.isNotBlank() },
        )
    }

    private fun defaultMessage(status: Int): String = when (status) {
        400 -> "The request was not valid."
        401 -> "Authentication required."
        403 -> "You do not have permission to do that."
        404 -> "The requested item was not found."
        409 -> "This action cannot be completed right now."
        else -> if (status >= 500) {
            "The server had a problem. Please try again."
        } else {
            "Request failed ($status)."
        }
    }

    companion object {
        inline fun <reified T> decodeJson(text: String): T = try {
            ApiJson.decodeFromString<T>(text)
        } catch (_: Exception) {
            throw ApiException(
                status = 0,
                message = "The server sent an unexpected response.",
            )
        }
    }
}

suspend inline fun <reified T> ApiClient.getJson(
    path: String,
    query: Map<String, String?> = emptyMap(),
): T = ApiClient.decodeJson(get(path, query))

suspend inline fun <reified T> ApiClient.postJson(path: String, body: String = "{}"): T =
    ApiClient.decodeJson(post(path, body))

suspend inline fun <reified T> ApiClient.patchJson(path: String, body: String): T =
    ApiClient.decodeJson(patch(path, body))

suspend inline fun <reified T> ApiClient.deleteJson(path: String): T =
    ApiClient.decodeJson(delete(path))
