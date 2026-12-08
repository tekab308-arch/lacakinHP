package com.lacakhp.app

import fr.acinq.secp256k1.Secp256k1
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

data class DerivedKeys(
    val aesKeyBytes: ByteArray,
    val nostrPrivKeyBytes: ByteArray,
    val nostrPubKeyHex: String,
    val version: String
)

/**
 * Provides zero-knowledge E2EE (AES-256-GCM) and Nostr BIP-340 Schnorr signing
 * derived deterministically from (deviceId + secret) via PBKDF2 v2 or legacy SHA-256 v1.
 */
object CryptoHelper {

    const val VERSION_V1 = "v1"
    const val VERSION_V2 = "v2"
    const val MIN_CUSTOM_PASSPHRASE_CHARS = 10
    const val MIN_DEVICE_ID_CHARS = 8
    private const val PBKDF2_ITERATIONS = 100_000

    private val COMMON_WEAK_SECRETS = setOf(
        "1234567890", "0123456789", "0987654321", "123456789012",
        "1111111111", "0000000000", "1122334455", "1231231234",
        "qwertyuiop", "qwerty1234", "asdfghjkl", "password12",
        "password123", "passphrase", "rahasia123", "indonesia1",
        "indonesia123", "lacakhp123", "lacakhp2025", "lacakhp2026",
        "bismillah1"
    )

    private val COMMON_WEAK_DEVICE_IDS = setOf(
        "lacakhp", "lacakhp1", "lacakhp-hp", "android1",
        "handphone", "smartphone", "device-1", "device01",
        "12345678", "samsung1", "xiaomi12"
    )

    private val random = SecureRandom()

    @Volatile
    private var cachedKeys: Pair<String, DerivedKeys>? = null

    // 256 unambiguous Indonesian/common words -> 12 words = 96 bits of entropy.
    private val WORDLIST = listOf(
        "abadi", "awan", "angin", "api", "apel", "asam", "atap", "ayam",
        "badai", "baja", "bakti", "balai", "bambu", "bangku", "banjir", "bantu",
        "bara", "baris", "batik", "batu", "bawang", "bayam", "bayi", "bebek",
        "bedug", "bekal", "belah", "belut", "benang", "benda", "benih", "beras",
        "berita", "besi", "beton", "biaya", "bibir", "bibit", "bidan", "bintang",
        "biola", "biru", "bisa", "bisik", "bola", "boneka", "borong", "botol",
        "buah", "buana", "buaya", "bubur", "budaya", "budi", "buka", "bukit",
        "buku", "bulan", "bulu", "bumbu", "bunga", "buntut", "burung", "busur",
        "cabai", "cahaya", "cakap", "cakar", "camar", "candi", "cangkir", "capai",
        "cat", "catur", "celah", "cepat", "cerah", "cerita", "cermin", "cinta",
        "cipta", "cocok", "coba", "contoh", "corak", "cuaca", "cukup", "curah",
        "dada", "dadu", "dagang", "dahan", "dahulu", "damai", "danau", "dapur",
        "darat", "darah", "dasar", "datang", "daun", "daya", "debu", "dekat",
        "delima", "demi", "denda", "dengar", "depan", "deras", "desa", "detik",
        "dewa", "diam", "didik", "dingin", "dini", "doa", "domba", "dompet",
        "dorong", "dua", "duduk", "duka", "dunia", "dupa", "duri", "dusun",
        "ekor", "elang", "emas", "embun", "empat", "enak", "enam", "enggan",
        "fajar", "fakir", "fasih", "fosil", "foto", "fungsi", "gading", "gagah",
        "gagak", "gajah", "gaji", "galak", "gali", "gambar", "gamelan", "gandum",
        "ganggu", "ganjil", "ganti", "garam", "garis", "garuda", "gasing", "gatal",
        "gaya", "gayung", "gedung", "gelang", "gelap", "gelas", "gelombang", "gema",
        "gempa", "gemuk", "gendang", "genap", "gerak", "gerbang", "gergaji", "getah",
        "gigi", "gigih", "gila", "gilir", "gitar", "gizi", "goa", "goda",
        "golok", "goreng", "gosok", "goyang", "gubuk", "gudang", "gugur", "gula",
        "gulung", "gumpal", "guna", "guncang", "gunting", "gunung", "gurau", "gurih",
        "guru", "guruh", "gusur", "habis", "hadap", "hadiah", "hadir", "hafal",
        "hajat", "hakim", "halaman", "halang", "halus", "hama", "hamba", "hampa",
        "hampir", "handuk", "hangat", "hantar", "hantu", "hapus", "harap", "harga",
        "hari", "harimau", "harta", "harum", "harus", "hasil", "hati", "haus",
        "hawa", "hebat", "helai", "hemat", "hembus", "hendak", "hening", "henti"
    )

    fun generateSeedphrase(wordCount: Int = 12): String {
        val words = List(wordCount) {
            WORDLIST[random.nextInt(WORDLIST.size)]
        }
        return words.joinToString(" ")
    }

    fun generateRandomHex(byteCount: Int = 2): String {
        val bytes = ByteArray(byteCount).apply { random.nextBytes(this) }
        return bytes.toHex()
    }

    fun normalizeSeedphrase(seedphrase: String): String {
        return seedphrase.trim()
            .lowercase()
            .replace(Regex("\\s+"), " ")
    }

    fun sanitizeDeviceId(raw: String): String {
        return raw.trim()
            .lowercase()
            .replace(Regex("[^a-z0-9_-]"), "-")
            .replace(Regex("-+"), "-")
            .trim('-')
    }

    /**
     * Validates a manually edited device ID to prevent trivially guessable relay salts.
     * Returns null when valid, or a user-facing Indonesian error message when too weak.
     */
    fun validateDeviceId(raw: String): String? {
        val clean = sanitizeDeviceId(raw)
        if (clean.length < MIN_DEVICE_ID_CHARS) {
            return "ID Perangkat minimal $MIN_DEVICE_ID_CHARS karakter (mis. 'samsung-a21-8f3a1c2d') agar tidak mudah ditebak."
        }
        if (clean.toSet().size < 4 || clean in COMMON_WEAK_DEVICE_IDS) {
            return "ID Perangkat terlalu umum. Tambahkan kombinasi kata atau akhiran acak yang unik."
        }
        return null
    }

    /**
     * Validates a custom secret passphrase or 12-word seedphrase against brute-force risks.
     * Returns null when strong enough, or a user-facing Indonesian error message otherwise.
     */
    fun validateSecret(raw: String, deviceId: String = ""): String? {
        val norm = normalizeSeedphrase(raw)
        if (norm.length < MIN_CUSTOM_PASSPHRASE_CHARS) {
            return "Kunci rahasia minimal $MIN_CUSTOM_PASSPHRASE_CHARS karakter (mis. 'kopi hitam pagi' atau 12 kata Seedphrase)."
        }
        val words = norm.split(" ").filter { it.isNotEmpty() }
        if (words.size >= 12) {
            if (words.toSet().size < 6) {
                return "Seedphrase harus terdiri dari kata-kata yang bervariasi, bukan kata yang diulang."
            }
            return null
        }
        if (norm.replace(" ", "").toSet().size < 4) {
            return "Gunakan minimal 4 huruf/angka yang berbeda agar sandi tidak mudah ditebak."
        }
        val cleanDev = sanitizeDeviceId(deviceId)
        val normCompact = norm.replace(Regex("[\\s_-]+"), "")
        val devCompact = cleanDev.replace(Regex("[\\s_-]+"), "")
        if (devCompact.isNotEmpty() && (normCompact == devCompact || norm == cleanDev)) {
            return "Kata sandi tidak boleh sama dengan ID Perangkat."
        }
        if (norm in COMMON_WEAK_SECRETS || ("123456789" in norm && norm.length <= 13)) {
            return "Kata sandi terlalu umum dan rentan ditebak. Gunakan frasa unik minimal 3 kata."
        }
        return null
    }

    fun deriveKeys(
        deviceId: String,
        seedphrase: String,
        version: String = VERSION_V2
    ): DerivedKeys {
        val normDevice = deviceId.trim().lowercase()
        val normSeed = normalizeSeedphrase(seedphrase)
        val normVersion = if (version == VERSION_V1) VERSION_V1 else VERSION_V2
        val cacheKey = "$normVersion|$normDevice|$normSeed"

        cachedKeys?.let { (key, value) ->
            if (key == cacheKey) return value
        }

        val aesKeyBytes: ByteArray
        var privCandidate: ByteArray

        if (normVersion == VERSION_V1) {
            aesKeyBytes = sha256("lacakhp:aes:v1:$normDevice:$normSeed".toByteArray(StandardCharsets.UTF_8))
            privCandidate = sha256("lacakhp:nostr:v1:$normDevice:$normSeed".toByteArray(StandardCharsets.UTF_8))
        } else {
            val salt = "lacakhp:v2:$normDevice".toByteArray(StandardCharsets.UTF_8)
            val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            val spec = PBEKeySpec(normSeed.toCharArray(), salt, PBKDF2_ITERATIONS, 512)
            val master = try {
                factory.generateSecret(spec).encoded
            } finally {
                spec.clearPassword()
            }
            aesKeyBytes = master.copyOfRange(0, 32)
            privCandidate = master.copyOfRange(32, 64)
        }

        while (!Secp256k1.secKeyVerify(privCandidate)) {
            privCandidate = sha256(privCandidate)
        }

        val fullPub = Secp256k1.pubkeyCreate(privCandidate)
        val xOnlyPub = fullPub.copyOfRange(1, 33)

        val derived = DerivedKeys(
            aesKeyBytes = aesKeyBytes,
            nostrPrivKeyBytes = privCandidate,
            nostrPubKeyHex = xOnlyPub.toHex(),
            version = normVersion
        )
        cachedKeys = cacheKey to derived
        return derived
    }

    fun encryptPayload(aesKeyBytes: ByteArray, plaintext: String): String {
        val iv = ByteArray(12).apply { random.nextBytes(this) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(aesKeyBytes, "AES"), GCMParameterSpec(128, iv))
        val ciphertext = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))

        val encoder = java.util.Base64.getUrlEncoder().withoutPadding()
        val ivB64 = encoder.encodeToString(iv)
        val ctB64 = encoder.encodeToString(ciphertext)
        return "v1:$ivB64:$ctB64"
    }

    /**
     * Decrypts a "v1:<ivB64Url>:<ctB64Url>" AES-256-GCM payload using java.util.Base64
     * (API 26+) so both Android runtime and JVM unit tests execute identically.
     */
    fun decryptPayload(aesKeyBytes: ByteArray, wireContent: String): String? {
        return try {
            val parts = wireContent.split(":")
            if (parts.size != 3 || parts[0] != "v1") return null
            val decoder = java.util.Base64.getUrlDecoder()
            val iv = decoder.decode(parts[1])
            val ct = decoder.decode(parts[2])
            if (iv.size != 12 || ct.size < 16) return null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(aesKeyBytes, "AES"), GCMParameterSpec(128, iv))
            String(cipher.doFinal(ct), StandardCharsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Builds and signs a NIP-01 Nostr event JSON object ready for ["EVENT", <obj>].
     */
    fun createSignedNostrEvent(
        keys: DerivedKeys,
        kind: Int,
        createdAtSec: Long,
        tags: List<List<String>>,
        encryptedContent: String
    ): Pair<String, String> {
        val tagsArray = JSONArray()
        for (tag in tags) {
            val inner = JSONArray()
            for (v in tag) inner.put(v)
            tagsArray.put(inner)
        }

        // Canonical NIP-01 commitment serialization (no extra whitespace, no '/' escaping).
        val canonical = buildString {
            append("[0,")
            append(JSONObject.quote(keys.nostrPubKeyHex))
            append(",")
            append(createdAtSec)
            append(",")
            append(kind)
            append(",")
            append(tagsArray.toString())
            append(",")
            append(JSONObject.quote(encryptedContent))
            append("]")
        }

        val idBytes = sha256(canonical.toByteArray(StandardCharsets.UTF_8))
        val idHex = idBytes.toHex()
        val auxRand = ByteArray(32).apply { random.nextBytes(this) }
        val sigBytes = Secp256k1.signSchnorr(idBytes, keys.nostrPrivKeyBytes, auxRand)
        val sigHex = sigBytes.toHex()

        val eventObj = JSONObject().apply {
            put("id", idHex)
            put("pubkey", keys.nostrPubKeyHex)
            put("created_at", createdAtSec)
            put("kind", kind)
            put("tags", tagsArray)
            put("content", encryptedContent)
            put("sig", sigHex)
        }
        return Pair(idHex, eventObj.toString())
    }

    /**
     * Verifies NIP-01 canonical SHA-256 event commitment ID and 64-byte BIP-340 Schnorr signature.
     */
    fun verifySignedNostrEvent(eventObj: JSONObject, expectedPubHex: String): Boolean {
        return try {
            val id = eventObj.optString("id", "").lowercase()
            val pubkey = eventObj.optString("pubkey", "").lowercase()
            val sig = eventObj.optString("sig", "").lowercase()
            if (id.length != 64 || pubkey.length != 64 || sig.length != 128) return false
            if (pubkey != expectedPubHex.lowercase()) return false
            if (!eventObj.has("created_at") || !eventObj.has("kind") || !eventObj.has("tags") || !eventObj.has("content")) {
                return false
            }

            val createdAt = eventObj.getLong("created_at")
            val kind = eventObj.getInt("kind")
            val tags = eventObj.getJSONArray("tags")
            val content = eventObj.getString("content")

            val canonical = buildString {
                append("[0,")
                append(JSONObject.quote(pubkey))
                append(",")
                append(createdAt)
                append(",")
                append(kind)
                append(",")
                append(tags.toString())
                append(",")
                append(JSONObject.quote(content))
                append("]")
            }

            val computedIdBytes = sha256(canonical.toByteArray(StandardCharsets.UTF_8))
            if (computedIdBytes.toHex() != id) return false

            val sigBytes = hexToBytes(sig) ?: return false
            val pubBytes = hexToBytes(pubkey) ?: return false
            Secp256k1.verifySchnorr(sigBytes, computedIdBytes, pubBytes)
        } catch (_: Exception) {
            false
        }
    }

    private fun hexToBytes(hex: String): ByteArray? {
        if (hex.length % 2 != 0) return null
        return try {
            ByteArray(hex.length / 2) { i ->
                hex.substring(i * 2, i * 2 + 2).toInt(16).toByte()
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun sha256(input: ByteArray): ByteArray {
        return MessageDigest.getInstance("SHA-256").digest(input)
    }

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}
