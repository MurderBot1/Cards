package com.bindercardtracker.binder

import java.math.BigInteger
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.RSAPublicKeySpec

/**
 * Verifies a release's signed installer list on Android; the same format and keys as the desktop apps'
 * native/binder/src/update_signature.hpp (BUILDING.md, "Signed updates").
 */
object UpdateSignature {
    /** True when [signature] is an RSA SHA-256 signature of [message] under one of [keys] (moduli in hex). */
    fun verify(keys: List<String>, message: ByteArray, signature: ByteArray): Boolean = keys.any { key ->
        try {
            val spec = RSAPublicKeySpec(BigInteger(key, 16), BigInteger.valueOf(65537))
            Signature.getInstance("SHA256withRSA").run {
                initVerify(KeyFactory.getInstance("RSA").generatePublic(spec))
                update(message)
                verify(signature)
            }
        } catch (e: Exception) {
            false
        }
    }

    /** The SHA-256 the manifest lists for [file] in release [version], or null. */
    fun sha256For(manifest: String, version: String, file: String): String? {
        val lines = manifest.split('\n')
        if (lines.size < 3 || lines[0] != "binder-update 1" || lines[1] != "version $version") return null
        val line = Regex("^([0-9a-fA-F]{64}) [ *](.+)$")
        return lines.drop(2).mapNotNull { line.find(it) }.filter { it.groupValues[2] == file }
            .singleOrNull()?.groupValues?.get(1)?.lowercase()
    }
}
