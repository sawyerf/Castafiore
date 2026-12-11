import logger from '~/utils/logger'

/*
 * Network profiles: one server, two addresses.
 *
 * A server (config) may have:
 *   url        - main (external) address, always used when not at home
 *   localUrl   - address inside the home network
 *   netProfile - {
 *     enabled: bool,
 *     home: { streamFormat, maxBitRate, isSongCaching },
 *     away: { streamFormat, maxBitRate, isSongCaching },
 *   }
 *
 * A profile field set to null (or missing) means "use the global setting".
 * "home" is detected by asking the local address for ping.view:
 * if it answers quickly, we are in the home network.
 */

export const PROBE_TIMEOUT = 1500

export const defaultNetProfile = {
	enabled: true,
	home: { streamFormat: 'raw', maxBitRate: 0, isSongCaching: false },
	away: { streamFormat: 'opus', maxBitRate: 128, isSongCaching: true },
}

export const PROFILE_KEYS = ['streamFormat', 'maxBitRate', 'isSongCaching']

export const normalizeUrl = (url) => (url || '').trim().replace(/\/+$/, '')

export const hasLocalUrl = (config) => {
	return !!(config?.url && config?.localUrl && normalizeUrl(config.localUrl) !== normalizeUrl(config.url))
}

// Url to use for a given network state
export const getActiveUrl = (config, network) => {
	if (network === 'home' && hasLocalUrl(config)) return normalizeUrl(config.localUrl)
	return config?.url
}

// Profile (home/away) of the server for the given network state, or null
export const getActiveProfile = (config, network) => {
	if (!config?.netProfile?.enabled) return null
	if (network === 'home') return config.netProfile.home || null
	if (network === 'away') return config.netProfile.away || null
	return null
}

// Global settings with the active profile applied on top
export const applyProfile = (settings, profile) => {
	if (!profile) return settings
	const result = { ...settings }
	PROFILE_KEYS.forEach((key) => {
		if (profile[key] !== null && profile[key] !== undefined) result[key] = profile[key]
	})
	return result
}

// Quality used for explicit downloads (album/playlist "Download"):
// these are meant for offline listening, so use the "away" profile if there is one.
export const getDownloadQuality = (config, settings) => {
	const profile = config?.netProfile?.enabled ? config.netProfile.away : null
	const effective = applyProfile(settings, profile)
	return { streamFormat: effective.streamFormat, maxBitRate: effective.maxBitRate }
}

const ipToInt = (ip) => {
	const parts = (ip || '').split('.').map(Number)
	if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) return null
	return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
}

const intToIp = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')

// Id of the current Wi-Fi / Ethernet network: its subnet (e.g. "wifi:192.168.1.0/255.255.255.0").
// Works without location permission (the Wi-Fi name would need it). null for other networks.
export const getNetworkKey = (netState) => {
	if (!netState || !['wifi', 'ethernet'].includes(netState.type)) return null
	const ip = ipToInt(netState.details?.ipAddress)
	if (ip === null) return null
	const mask = ipToInt(netState.details?.subnet) ?? ipToInt('255.255.255.0')
	return `${netState.type}:${intToIp((ip & mask) >>> 0)}/${intToIp(mask)}`
}

// Quick guess before the probe answers: known home subnet -> home, other Wi-Fi -> away
export const guessNetwork = (netState, homeNetworks = []) => {
	const key = getNetworkKey(netState)
	if (!key || !homeNetworks.length) return null
	return homeNetworks.includes(key) ? 'home' : 'away'
}

// ping.view on an address with a timeout. Resolves { ok, json?, error? }, never rejects.
export const pingUrl = async (baseUrl, query, timeout = PROBE_TIMEOUT) => {
	const url = `${normalizeUrl(baseUrl)}/rest/ping.view?${query}&f=json`
	const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
	let timer = null

	try {
		const res = await Promise.race([
			fetch(url, controller ? { signal: controller.signal } : undefined),
			new Promise((_, reject) => {
				timer = setTimeout(() => {
					controller?.abort()
					reject(new Error('timeout'))
				}, timeout)
			}),
		])
		const json = await res.json()
		const response = json?.['subsonic-response']
		if (response?.status === 'ok') return { ok: true, json: response }
		return { ok: false, error: response?.error?.message || 'Bad answer' }
	} catch (error) {
		return { ok: false, error: error?.message || String(error) }
	} finally {
		clearTimeout(timer)
	}
}

// Returns true if the local address of the server answers in time
export const probeLocal = async (config, timeout = PROBE_TIMEOUT) => {
	if (!hasLocalUrl(config) || !config?.query) return false
	const res = await pingUrl(config.localUrl, config.query, timeout)
	if (!res.ok) logger.info('probeLocal', `${normalizeUrl(config.localUrl)} unreachable: ${res.error}`)
	return res.ok
}
