import React from 'react'
import { Text, View, ScrollView, Pressable } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Icon from 'react-native-vector-icons/FontAwesome'

import { useConfig, useSetConfig, useNetwork } from '~/contexts/config'
import { useSettings, useSetSettings } from '~/contexts/settings'
import { useTheme } from '~/contexts/theme'
import { defaultNetProfile, normalizeUrl, pingUrl } from '~/utils/network'
import ButtonSwitch from '~/components/settings/ButtonSwitch'
import ButtonText from '~/components/settings/ButtonText'
import Header from '~/components/Header'
import mainStyles from '~/styles/main'
import OptionInput from '~/components/settings/OptionInput'
import SelectItem from '~/components/settings/SelectItem'
import settingStyles from '~/styles/settings'
import size from '~/styles/size'
import TableItem from '~/components/settings/TableItem'

const FORMATS = [
	{ name: 'Raw', value: 'raw' },
	{ name: 'MP3', value: 'mp3' },
	{ name: 'AAC', value: 'aac' },
	{ name: 'Opus', value: 'opus' },
]

const BITRATES = [0, 64, 96, 128, 160, 192, 256, 320]

// Stored config (what is saved on disk) from the effective one given by useConfig()
const toStored = (config) => {
	const stored = { ...config, url: config.remoteUrl || config.url }
	delete stored.remoteUrl
	delete stored.network
	return stored
}

const isSameServer = (server, stored) => {
	return server.url === stored.url && server.query === stored.query && server.name === stored.name
}

const ServerNetwork = () => {
	const { t } = useTranslation()
	const insets = useSafeAreaInsets()
	const theme = useTheme()
	const config = useConfig()
	const setConfig = useSetConfig()
	const settings = useSettings()
	const setSettings = useSetSettings()
	const { network, recheck } = useNetwork()
	const [localUrl, setLocalUrl] = React.useState(config.localUrl || '')
	const [testResult, setTestResult] = React.useState(null)
	const [isTesting, setIsTesting] = React.useState(false)
	const [tab, setTab] = React.useState('home')

	const netProfile = config.netProfile || { ...defaultNetProfile, enabled: false }
	const profile = netProfile[tab] || {}

	const saveServer = (patch) => {
		const oldStored = toStored(config)
		const newStored = { ...oldStored, ...patch }
		AsyncStorage.setItem('config', JSON.stringify(newStored))
		setConfig(newStored)
		setSettings({
			...settings,
			servers: settings.servers.map((server) => isSameServer(server, oldStored) ? { ...server, ...patch } : server)
		})
	}

	const setProfileValue = (key, value) => {
		saveServer({
			netProfile: {
				...netProfile,
				[tab]: { ...profile, [key]: value },
			}
		})
	}

	const saveLocalUrl = async () => {
		const url = normalizeUrl(localUrl)
		setLocalUrl(url)
		const patch = { localUrl: url || undefined }
		// First local address: enable profiles with sensible defaults
		if (url && !config.netProfile) patch.netProfile = defaultNetProfile
		saveServer(patch)

		if (!url) {
			setTestResult(null)
			return
		}
		setIsTesting(true)
		const res = await pingUrl(url, config.query, 4000)
		setIsTesting(false)
		setTestResult(res)
	}

	if (!config.url) return null

	const statusText = (() => {
		if (!config.localUrl) return t('network.No local address')
		if (network === 'home') return t('network.Home network')
		if (network === 'away') return t('network.Away')
		return t('network.Checking')
	})()

	const inheritText = t('network.As in settings')

	return (
		<ScrollView
			style={mainStyles.mainContainer(theme)}
			contentContainerStyle={mainStyles.contentMainContainer(insets)}
		>
			<Header title={t('network.Network')} />
			<View style={settingStyles.contentMainContainer}>
				<View style={settingStyles.optionsContainer(theme)}>
					<View style={{ flexDirection: 'column', alignItems: 'center', width: '100%', minHeight: 60, marginTop: 20, paddingBottom: 20 }}>
						<View style={{ aspectRatio: 1, backgroundColor: theme.primaryTouch, borderRadius: 5, alignItems: 'center', justifyContent: 'center', padding: 10 }}>
							<Icon name={network === 'home' ? 'home' : 'globe'} size={size.icon.large} color={theme.innerTouch} />
						</View>
						<Text style={{ color: theme.primaryText, fontSize: size.text.medium, marginTop: 10 }}>{statusText}</Text>
						<Text numberOfLines={1} style={{ color: theme.secondaryText, fontSize: size.text.small, marginTop: 5 }}>{config.url}</Text>
					</View>
				</View>
				{!!config.localUrl && (
					<ButtonText text={t('network.Check now')} onPress={recheck} />
				)}

				<Text style={settingStyles.titleContainer(theme)}>{t('network.Addresses')}</Text>
				<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
					<TableItem title={t('network.External address')} value={config.remoteUrl || config.url} />
					<OptionInput
						title={t('network.Local address')}
						placeholder="http://192.168.1.10:4533"
						value={localUrl}
						inputMode="url"
						onChangeText={(text) => setLocalUrl(text)}
						isLast
					/>
				</View>
				<Text style={settingStyles.description(theme)}>{t('network.Local address Description')}</Text>
				{testResult && (
					<View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10, marginStart: 5 }}>
						<Icon name="circle" size={10} color={testResult.ok ? 'green' : 'red'} />
						<Text style={{ color: theme.primaryText, fontSize: size.text.small, marginStart: 5 }}>
							{testResult.ok ? t('network.Local address answers') : `${t('network.Local address does not answer')}: ${testResult.error}`}
						</Text>
					</View>
				)}
				<ButtonText
					text={isTesting ? t('network.Checking') : t('network.Save and test')}
					onPress={saveLocalUrl}
					disabled={isTesting}
				/>

				{!!config.localUrl && (
					<>
						<Text style={settingStyles.titleContainer(theme)}>{t('network.Profiles')}</Text>
						<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
							<ButtonSwitch
								title={t('network.Use network profiles')}
								value={!!netProfile.enabled}
								onPress={() => saveServer({ netProfile: { ...netProfile, enabled: !netProfile.enabled } })}
								isLast
							/>
						</View>
						<Text style={settingStyles.description(theme)}>{t('network.Profiles Description')}</Text>
					</>
				)}

				{!!config.localUrl && netProfile.enabled && (
					<>
						<View style={{ flexDirection: 'row', width: '100%', marginBottom: 15, gap: 10 }}>
							{['home', 'away'].map((id) => (
								<Pressable
									key={id}
									onPress={() => setTab(id)}
									style={({ pressed }) => ([mainStyles.opacity({ pressed }), {
										flex: 1,
										flexDirection: 'row',
										alignItems: 'center',
										justifyContent: 'center',
										paddingVertical: 10,
										borderRadius: 5,
										backgroundColor: tab === id ? theme.primaryTouch : theme.secondaryBack,
									}])}
								>
									<Icon name={id === 'home' ? 'home' : 'globe'} size={size.icon.tiny} color={tab === id ? theme.innerTouch : theme.primaryText} />
									<Text style={{ marginStart: 8, fontSize: size.text.medium, color: tab === id ? theme.innerTouch : theme.primaryText }}>
										{id === 'home' ? t('network.At home') : t('network.Outside')}
										{network === id ? ' •' : ''}
									</Text>
								</Pressable>
							))}
						</View>

						<Text style={settingStyles.titleContainer(theme)}>{t('settings.player.Stream format')}</Text>
						<View style={[settingStyles.optionsContainer(theme), { marginBottom: 20 }]}>
							<SelectItem
								text={`${inheritText} (${settings.streamFormat})`}
								icon="sliders"
								isSelect={profile.streamFormat === null || profile.streamFormat === undefined}
								onPress={() => setProfileValue('streamFormat', null)}
							/>
							{FORMATS.map((item) => (
								<SelectItem
									key={item.value}
									text={item.name}
									icon="file-audio-o"
									isSelect={profile.streamFormat === item.value}
									onPress={() => setProfileValue('streamFormat', item.value)}
								/>
							))}
						</View>

						<Text style={settingStyles.titleContainer(theme)}>{t('settings.player.Max bitrate')}</Text>
						<View style={[settingStyles.optionsContainer(theme), { marginBottom: 20 }]}>
							<SelectItem
								text={`${inheritText} (${settings.maxBitRate || 'Default'})`}
								icon="sliders"
								isSelect={profile.maxBitRate === null || profile.maxBitRate === undefined}
								onPress={() => setProfileValue('maxBitRate', null)}
								disabled={profile.streamFormat === 'raw'}
							/>
							{BITRATES.map((value) => (
								<SelectItem
									key={value}
									text={value === 0 ? 'Default' : `${value}`}
									icon="tachometer"
									isSelect={profile.maxBitRate === value}
									onPress={() => setProfileValue('maxBitRate', value)}
									disabled={profile.streamFormat === 'raw'}
								/>
							))}
						</View>

						<Text style={settingStyles.titleContainer(theme)}>{t('Cache')}</Text>
						<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
							<SelectItem
								text={`${inheritText} (${settings.isSongCaching ? t('network.On') : t('network.Off')})`}
								icon="sliders"
								isSelect={profile.isSongCaching === null || profile.isSongCaching === undefined}
								onPress={() => setProfileValue('isSongCaching', null)}
							/>
							<SelectItem
								text={t('network.On')}
								icon="cloud-download"
								isSelect={profile.isSongCaching === true}
								onPress={() => setProfileValue('isSongCaching', true)}
							/>
							<SelectItem
								text={t('network.Off')}
								icon="ban"
								isSelect={profile.isSongCaching === false}
								onPress={() => setProfileValue('isSongCaching', false)}
							/>
						</View>
						<Text style={settingStyles.description(theme)}>{t('network.Cache Description')}</Text>
					</>
				)}
			</View>
		</ScrollView>
	)
}

export default ServerNetwork
