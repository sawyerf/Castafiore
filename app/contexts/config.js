import AsyncStorage from '@react-native-async-storage/async-storage'
import NetInfo from '@react-native-community/netinfo'
import { AppState } from 'react-native'
import { initCacheSong } from '~/utils/cache'
import { getActiveUrl, hasLocalUrl, probeLocal, guessNetwork, getNetworkKey } from '~/utils/network'
import logger from '~/utils/logger'
import React from 'react'

const getConfig = async () => {
	const config = await AsyncStorage.getItem('config')
	if (config === null) return { url: null, username: null, query: null }
	return JSON.parse(config)
}

const ConfigContext = React.createContext()
const SetConfigContext = React.createContext()
const NetworkContext = React.createContext({ network: null, recheck: () => { } })

/*
 * useConfig() returns the *effective* config:
 *   url       - address currently in use (local at home, external otherwise)
 *   remoteUrl - external address as saved by the user
 *   network   - 'home' | 'away' | null (null = server has no local address)
 * useSetConfig() expects a *stored* config (url = external address).
 */
export const useConfig = () => React.useContext(ConfigContext)
export const useSetConfig = () => React.useContext(SetConfigContext)
export const useNetwork = () => React.useContext(NetworkContext)

// Cache folder must not depend on which address is used, otherwise
// switching network would "lose" cached songs. Keep the old naming
// (based on the external url) so existing caches stay valid.
const getFolderCache = (storedConfig) => storedConfig.url.replace(/[^a-zA-Z0-9]/g, '_')

// Wi-Fi networks (by subnet) where the local address answered, per server
const getHomeNetworks = async (storedConfig) => {
	try {
		const json = await AsyncStorage.getItem(`homeNetworks:${storedConfig.url}`)
		return json ? JSON.parse(json) : []
	} catch {
		return []
	}
}

const addHomeNetwork = async (storedConfig, key) => {
	if (!key) return
	const list = await getHomeNetworks(storedConfig)
	if (list.includes(key)) return
	AsyncStorage.setItem(`homeNetworks:${storedConfig.url}`, JSON.stringify([...list, key].slice(-5)))
		.catch(() => { })
}

export const ConfigProvider = ({ children }) => {
	const [storedConfig, setStoredConfig] = React.useState({})
	const [network, setNetwork] = React.useState(null)
	const probeSeq = React.useRef(0)

	React.useEffect(() => {
		if (storedConfig.url) return
		getConfig().then((data) => setStoredConfig(data))
	}, [])

	const applyNetwork = React.useCallback((next, reason) => {
		setNetwork((prev) => {
			if (prev !== next) logger.info('Network', `Switch to ${next} (${reason})`)
			return next
		})
	}, [])

	const recheck = React.useCallback(async () => {
		if (!storedConfig.url || !hasLocalUrl(storedConfig)) {
			setNetwork(null)
			return
		}
		const seq = ++probeSeq.current
		const netState = await NetInfo.fetch().catch(() => null)
		if (seq !== probeSeq.current) return

		// Mobile data (without VPN): the local address cannot answer, no need to wait for the probe
		if (netState?.type === 'cellular') {
			applyNetwork('away', 'mobile data')
			return
		}

		// Known home Wi-Fi: switch right away, the probe below confirms (or not)
		const key = getNetworkKey(netState)
		const homeNetworks = await getHomeNetworks(storedConfig)
		if (seq !== probeSeq.current) return
		const guess = guessNetwork(netState, homeNetworks)
		if (guess) applyNetwork(guess, 'known network')

		const isHome = await probeLocal(storedConfig)
		if (seq !== probeSeq.current) return
		if (isHome) addHomeNetwork(storedConfig, key)
		applyNetwork(isHome ? 'home' : 'away', isHome ? storedConfig.localUrl : storedConfig.url)
	}, [storedConfig.url, storedConfig.localUrl, storedConfig.query, applyNetwork])

	// Detect home network: on start, on network change and when app comes back to foreground
	React.useEffect(() => {
		// Server or its addresses changed: forget the previous result until the new check answers
		setNetwork(null)
		recheck()
		if (!hasLocalUrl(storedConfig)) return

		let debounce = null
		const scheduleCheck = () => {
			clearTimeout(debounce)
			debounce = setTimeout(recheck, 700)
		}
		let lastKey = null
		const unsubscribeNet = NetInfo.addEventListener((state) => {
			// Only react to real changes (type / connected / wifi ip), not to signal strength updates
			const key = `${state.type}|${state.isConnected}|${state.details?.ipAddress || ''}`
			if (key === lastKey) return
			lastKey = key
			scheduleCheck()
		})
		const subAppState = AppState.addEventListener('change', (status) => {
			if (status === 'active') scheduleCheck()
		})
		return () => {
			clearTimeout(debounce)
			unsubscribeNet()
			subAppState?.remove?.()
		}
	}, [recheck])

	const config = React.useMemo(() => {
		if (!storedConfig.url) return storedConfig
		return {
			...storedConfig,
			url: getActiveUrl(storedConfig, network),
			remoteUrl: storedConfig.url,
			network,
		}
	}, [storedConfig, network])

	React.useEffect(() => {
		if (!storedConfig.url) return
		global.config = { ...config, folderCache: getFolderCache(storedConfig) }
	}, [config])

	React.useEffect(() => {
		if (!storedConfig.url) return
		global.config = { ...config, folderCache: getFolderCache(storedConfig) }
		initCacheSong()
		global.songsDownloading = []
	}, [storedConfig.url, storedConfig.username])

	const networkValue = React.useMemo(() => ({ network, recheck }), [network, recheck])

	return (
		<ConfigContext.Provider value={config}>
			<SetConfigContext.Provider value={setStoredConfig}>
				<NetworkContext.Provider value={networkValue}>
					{children}
				</NetworkContext.Provider>
			</SetConfigContext.Provider>
		</ConfigContext.Provider>
	)
}
