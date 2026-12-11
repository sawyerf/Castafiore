import React from 'react'
import { Platform } from 'react-native'

import { SettingsProvider } from '~/contexts/settings'
import { RemoteProvider } from '~/contexts/remote'
import { ThemeProvider } from '~/contexts/theme'
import { ConfigProvider, useConfig } from '~/contexts/config'
import { SongProvider } from '~/contexts/song'
import { UpdateApiProvider } from '~/contexts/updateApi'
import { useSong, useSongDispatch } from '~/contexts/song'
import Player from '~/utils/player'
import logger from '~/utils/logger'

const PlayerEvent = () => {
	const song = useSong()
	const songDispatch = useSongDispatch()

	Player.useEvent(song, songDispatch)
}

// When the active address changes (left / came back home) while a song is loaded,
// reload it from the new address at the same position.
const NetworkSwitch = () => {
	const config = useConfig()
	const song = useSong()
	const songRef = React.useRef(song)
	const prevUrl = React.useRef(config?.url)
	const prevServer = React.useRef(config?.remoteUrl)
	songRef.current = song

	React.useEffect(() => {
		const oldUrl = prevUrl.current
		const oldServer = prevServer.current
		prevUrl.current = config?.url
		prevServer.current = config?.remoteUrl

		if (Platform.OS === 'web' || !Player.saveState) return
		if (!oldUrl || !config?.url || oldUrl === config.url) return
		if (oldServer !== config.remoteUrl) return // another server: the queue is reset elsewhere

		// Let the other providers update global.config / quality first
		const timer = setTimeout(async () => {
			const current = songRef.current
			const track = current?.queue?.[current.index]
			if (!track || track.isLiveStream || track.type === 'radio') return
			try {
				const state = await Player.saveState()
				logger.info('Network', `Reload current song from ${global.config?.url}`)
				await Player.loadSong(global.config, current.queue, current.index)
				await Player.restoreState(state)
				if (!state?.isPlaying) await Player.pauseSong()
			} catch (error) {
				logger.error('Network', error)
			}
		}, 300)
		return () => clearTimeout(timer)
	}, [config?.url])

	return null
}

const AppProvider = ({ children }) => {
	return (
		<ConfigProvider>
			<SongProvider>
				<SettingsProvider>
					<ThemeProvider>
						<UpdateApiProvider>
							<RemoteProvider>
								<PlayerEvent />
								<NetworkSwitch />
								{children}
							</RemoteProvider>
						</UpdateApiProvider>
					</ThemeProvider>
				</SettingsProvider>
			</SongProvider>
		</ConfigProvider>
	)
}

export default AppProvider