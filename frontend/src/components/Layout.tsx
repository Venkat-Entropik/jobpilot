import {
  Alert, AlertIcon, Avatar, Box, Drawer, DrawerBody, DrawerContent, DrawerOverlay, Flex, FormControl, FormLabel, HStack, IconButton, Menu, MenuButton, MenuItem, MenuList,
  Spacer, Switch, Text, useColorMode, useColorModeValue, useDisclosure, VStack, Link as CLink, Heading,
} from '@chakra-ui/react';
import { HamburgerIcon, MoonIcon, SunIcon } from '@chakra-ui/icons';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { post } from '../lib/api';
import { useDemo, useMe, useSaveSettings, useSettings, useThemeSync } from '../hooks/app';

const NAV = [
  { to: '/', label: 'Dashboard', icon: '📊' },
  { to: '/jobs', label: 'Job Explorer', icon: '🔎' },
  { to: '/applications', label: 'Applications', icon: '🗂️' },
  { to: '/profile', label: 'Candidate Profile', icon: '👤' },
  { to: '/preferences', label: 'Job Preferences', icon: '🎯' },
  { to: '/sources', label: 'Job Sources', icon: '🌐' },
  { to: '/ai', label: 'AI Settings', icon: '🤖' },
  { to: '/integrations', label: 'Integrations', icon: '🔌' },
  { to: '/automation', label: 'Automation', icon: '⏱️' },
  { to: '/settings', label: 'Settings', icon: '⚙️' },
];

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const active = useColorModeValue('brand.50', 'whiteAlpha.200');
  const activeColor = useColorModeValue('brand.700', 'brand.200');
  return (
    <VStack align="stretch" spacing={1} as="nav" aria-label="Main">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={onNavigate}>
          {({ isActive }) => (
            <HStack px={3} py={2} borderRadius="lg" bg={isActive ? active : 'transparent'} color={isActive ? activeColor : undefined} fontWeight={isActive ? 600 : 500} _hover={{ bg: active }}>
              <Text aria-hidden>{n.icon}</Text><Text>{n.label}</Text>
            </HStack>
          )}
        </NavLink>
      ))}
    </VStack>
  );
}

const Brand = () => (
  <HStack mb={6} px={2}>
    <Flex w={8} h={8} borderRadius="lg" bg="brand.500" color="white" align="center" justify="center" fontWeight="bold">J</Flex>
    <Heading size="md">JobPilot AI</Heading>
  </HStack>
);

export function Layout() {
  useThemeSync();
  const { colorMode, toggleColorMode } = useColorMode();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { showDemo, setShowDemo } = useDemo();
  const { data: me } = useMe();
  const { data: settings } = useSettings();
  const save = useSaveSettings();
  const qc = useQueryClient();
  const nav = useNavigate();
  const border = useColorModeValue('gray.200', 'gray.700');
  const surface = useColorModeValue('white', 'gray.800');

  const toggleTheme = () => {
    toggleColorMode();
    const next = colorMode === 'dark' ? 'light' : 'dark';
    if (settings) save.mutate({ theme: next, itemsPerPage: settings.itemsPerPage, compactMode: settings.compactMode });
  };
  const logout = async () => {
    await post('/auth/logout').catch(() => undefined);
    qc.clear();
    nav('/login');
  };

  return (
    <Flex minH="100vh">
      <Box as="aside" display={{ base: 'none', lg: 'block' }} w="260px" flexShrink={0} p={4} bg={surface} borderRightWidth="1px" borderColor={border} position="sticky" top={0} h="100vh" overflowY="auto">
        <Brand /><SidebarNav />
      </Box>
      <Drawer placement="left" isOpen={isOpen} onClose={onClose}>
        <DrawerOverlay />
        <DrawerContent><DrawerBody p={4}><Brand /><SidebarNav onNavigate={onClose} /></DrawerBody></DrawerContent>
      </Drawer>

      <Flex direction="column" flex="1" minW={0}>
        <Flex as="header" align="center" gap={3} px={{ base: 3, md: 6 }} py={3} bg={surface} borderBottomWidth="1px" borderColor={border} position="sticky" top={0} zIndex={10}>
          <IconButton display={{ lg: 'none' }} aria-label="Open navigation" icon={<HamburgerIcon />} variant="ghost" onClick={onOpen} />
          <Spacer />
          <FormControl display="flex" alignItems="center" w="auto">
            <FormLabel htmlFor="demo-toggle" mb={0} fontSize="sm" display={{ base: 'none', sm: 'block' }}>Show demo data</FormLabel>
            <Switch id="demo-toggle" isChecked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} aria-label="Show demo data" />
          </FormControl>
          <IconButton aria-label="Toggle dark mode" icon={colorMode === 'dark' ? <SunIcon /> : <MoonIcon />} variant="ghost" onClick={toggleTheme} />
          <Menu>
            <MenuButton aria-label="Account menu"><Avatar size="sm" name={me?.email} bg="brand.500" color="white" /></MenuButton>
            <MenuList><Text px={3} py={1} fontSize="sm" color="gray.500">{me?.email}</Text><MenuItem onClick={logout}>Sign out</MenuItem></MenuList>
          </Menu>
        </Flex>
        {showDemo && (
          <Alert status="warning" py={2} fontSize="sm">
            <AlertIcon />
            Demo data is visible. Items marked <b style={{ margin: '0 4px' }}>DEMO</b> are sample records, not real jobs or statistics.
            <CLink ml={2} onClick={() => setShowDemo(false)} textDecoration="underline" cursor="pointer">Hide</CLink>
          </Alert>
        )}
        <Box as="main" p={{ base: 4, md: 8 }} maxW="1400px" w="100%" mx="auto" flex="1"><Outlet /></Box>
      </Flex>
    </Flex>
  );
}
