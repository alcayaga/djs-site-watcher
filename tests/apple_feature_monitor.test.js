const AppleFeatureMonitor = require('../src/monitors/AppleFeatureMonitor');
const Monitor = require('../src/Monitor');
const Discord = require('discord.js');
const got = require('got');

// Mock external modules

jest.mock('discord.js');
jest.mock('got');
jest.mock('../src/storage');
jest.mock('../src/config');
jest.mock('../src/utils/logger', () => ({
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
}));

const logger = require('../src/utils/logger');

describe('AppleFeatureMonitor', () => {
    let client;
    let appleFeatureMonitor;
    let monitorConfig;
    let mockChannel;

    beforeEach(() => {
        jest.clearAllMocks();

        client = new Discord.Client();
        mockChannel = client.channels.cache.get('mockChannelId');

        monitorConfig = { keywords: ['chile', 'spanish'], url: 'http://apple.com/features', file: 'apple_feature.json' };
        appleFeatureMonitor = new AppleFeatureMonitor('AppleFeature', monitorConfig);
        appleFeatureMonitor.client = client; // Manually set client for testing check method

        // Default got mock
        got.mockResolvedValue({ body: '<html></html>' });
    });

    // Test parse method
    describe('parse method', () => {
        it('should parse HTML and extract features with matching keywords', () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="feature-a">
                        <h2>Feature A</h2>
                        <ul>
                            <li>Region 1</li>
                            <li>Chile</li>
                            <li>Spanish (Chile)</li>
                        </ul>
                    </div>
                    <div class="features" id="feature-b">
                        <h2>Feature B</h2>
                        <ul>
                            <li>Region 3</li>
                            <li>English</li>
                        </ul>
                    </div>
                </body>
                </html>
            `;
            const parsedData = appleFeatureMonitor.parse(html);
            expect(parsedData).toEqual({
                "Feature A": {
                    regions: ["Chile", "Spanish (Chile)"],
                    id: "feature-a",
                },
            });

        });

        it('should return empty object if no features match keywords', () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="feature-c">
                        <h2>Feature C</h2>
                        <ul>
                            <li>Region X</li>
                            <li>Germany</li>
                        </ul>
                    </div>
                </body>
                </html>
            `;
            const parsedData = appleFeatureMonitor.parse(html);
            expect(parsedData).toEqual({});
        });

        it('should return empty object if no features elements are found', () => {
            const html = `<html><body><div>No features here</div></body></html>`;
            const parsedData = appleFeatureMonitor.parse(html);
            expect(parsedData).toEqual({});
        });

        it('should strip footnote markers from feature headings and regions', () => {
            const iosHtml = `
                <html>
                <body>
                    <div class="features" id="apple-intelligence-notifications-summaries">
                        <h2 class="typography-headline">Apple&nbsp;Intelligence: Notifications: Summaries<sup data-footnote="numbered-news-entertainment-apps" class="footnote footnote-number"><a href="#footnote-4" aria-label="Footnote 4" data-modal-close="">4</a></sup></h2>
                        <ul>
                            <li>Spanish (Chile)<sup class="footnote footnote-number"><a href="#footnote-2" aria-label="Footnote 2">2</a></sup></li>
                            <li>Spanish (Latin America)</li>
                        </ul>
                    </div>
                </body>
                </html>
            `;
            expect(appleFeatureMonitor.parse(iosHtml)).toEqual({
                "Apple Intelligence: Notifications: Summaries": {
                    regions: ["Spanish (Chile)", "Spanish (Latin America)"],
                    id: "apple-intelligence-notifications-summaries",
                },
            });

            const watchOsHtml = `
                <html>
                <body>
                    <div class="section-content" id="communications-international-emergency">
                        <div class="table-heading">
                            <h2><span class="typography-label">Communications:</span> International Emergency Calling&nbsp;<sup class="footnote footnote-number"><a href="#footnote-4" aria-label="Footnote 4">4</a></sup><br>This feature is available when traveling abroad to the following countries and regions.</h2>
                        </div>
                        <div class="table-body">
                            <ul>
                                <li>Chile<sup class="footnote footnote-number"><a href="#footnote-5" aria-label="Footnote 5">5</a></sup></li>
                            </ul>
                        </div>
                    </div>
                </body>
                </html>
            `;
            expect(appleFeatureMonitor.parse(watchOsHtml)).toEqual({
                "Communications: International Emergency Calling This feature is available when traveling abroad to the following countries and regions.": {
                    regions: ["Chile"],
                    id: "communications-international-emergency",
                },
            });
        });

        it('should preserve non-footnote superscripts and legitimate numbers in headings and regions', () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="apple-tm">
                        <h4>Apple<sup>TM</sup> Feature iOS 27<sup class="footnote">1</sup></h4>
                        <ul>
                            <li>Spanish (Chile) 2<sup>nd</sup><sup class="footnote">3</sup></li>
                            <li>Chile Korean (2-Set)</li>
                        </ul>
                    </div>
                    <div class="features" id="maps-area">
                        <h4>Maps: Area (km<sup>2</sup>)<sup class="footnote"><a href="#footnote-2">2</a></sup></h4>
                        <ul>
                            <li>Chile Area (km<sup>2</sup>)<sup class="footnote">5</sup></li>
                        </ul>
                    </div>
                </body>
                </html>
            `;
            const parsedData = appleFeatureMonitor.parse(html);
            expect(parsedData).toEqual({
                "AppleTM Feature iOS 27": {
                    regions: ["Spanish (Chile) 2nd", "Chile Korean (2-Set)"],
                    id: "apple-tm",
                },
                "Maps: Area (km2)": {
                    regions: ["Chile Area (km2)"],
                    id: "maps-area",
                },
            });
        });

        it('should not detect changes in compare() when only footnote numbers change', () => {
            const buildHtml = (headingNum, regionNum) => `
                <html>
                <body>
                    <div class="features" id="apple-intelligence-notifications-summaries">
                        <h4>Apple&nbsp;Intelligence: Notifications: Summaries<sup class="footnote footnote-number"><a href="#footnote-${headingNum}">${headingNum}</a></sup></h4>
                        <ul>
                            <li>Spanish (Chile)<sup class="footnote footnote-number"><a href="#footnote-${regionNum}">${regionNum}</a></sup></li>
                            <li>Spanish (Latin America)</li>
                        </ul>
                    </div>
                </body>
                </html>
            `;

            appleFeatureMonitor.state = appleFeatureMonitor.parse(buildHtml(3, 5));
            const newData = appleFeatureMonitor.parse(buildHtml(4, 6));

            expect(appleFeatureMonitor.compare(newData)).toBeNull();
        });

        it('should strip attribute-only and link-only footnote markers without removing normal section links', () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="attr-link-footnotes">
                        <h4>Feature Name<span data-footnote="note">3</span><span role="doc-noteref">4</span></h4>
                        <ul>
                            <li>Spanish (Chile)<a href="#footnote-3">3</a></li>
                            <li><a href="#apple-maps-turn">Chile</a><a aria-label="Footnote 4">4</a><a data-footnote="note">5</a></li>
                        </ul>
                    </div>
                </body>
                </html>
            `;
            expect(appleFeatureMonitor.parse(html)).toEqual({
                "Feature Name": {
                    regions: ["Spanish (Chile)", "Chile"],
                    id: "attr-link-footnotes",
                },
            });
        });
    });

    // Test compare method
    describe('compare method', () => {
        const oldState = {
            "Feature 1": { regions: ["Region A"], id: "feature-1" },
            "Feature 2": { regions: ["Region X", "Region Y"], id: "feature-2" },
        };

        beforeEach(() => {
            appleFeatureMonitor.state = oldState;
        });

        it('should detect a completely new feature', () => {
            const newState = {
                ...oldState,
                "Feature 3": { regions: ["Region C"], id: "feature-3" },
            };
            const changes = appleFeatureMonitor.compare(newState);
            expect(changes.added).toEqual([
                { featureName: "Feature 3", region: "Region C", id: "feature-3" },
            ]);
        });

        it('should detect a new region for an existing feature', () => {
            const newState = {
                ...oldState,
                "Feature 1": { regions: ["Region A", "Region B"], id: "feature-1" },
            };
            const changes = appleFeatureMonitor.compare(newState);
            expect(changes.added).toEqual([
                { featureName: "Feature 1", region: "Region B", id: "feature-1" },
            ]);
        });

        it('should return null if no changes are detected', () => {
            const changes = appleFeatureMonitor.compare(oldState);
            expect(changes).toBeNull();
        });

        it('should handle empty old state', () => {
            appleFeatureMonitor.state = {};
            const newState = { "Feature 4": { regions: ["Region D"], id: "feature-4" } };
            const changes = appleFeatureMonitor.compare(newState);
            expect(changes.added).toEqual([
                { featureName: "Feature 4", region: "Region D", id: "feature-4" },
            ]);
        });

        it('should detect removed features and regions', () => {
            appleFeatureMonitor.state = {
                "Feature 1": { regions: ["Region A", "Region B"], id: "feature-1" },
                "Feature 2": { regions: ["Region C"], id: "feature-2" },
            };
            const newState = {
                "Feature 1": { regions: ["Region A"], id: "feature-1" },
            };
            const changes = appleFeatureMonitor.compare(newState);
            expect(changes.removed).toHaveLength(2);
            expect(changes.removed).toContainEqual({ featureName: "Feature 1", region: "Region B", id: "feature-1" });
            expect(changes.removed).toContainEqual({ featureName: "Feature 2", region: "Region C", id: "feature-2" });
        });
    });

    // Test saveState method
    describe('saveState method', () => {
        it('should overwrite state with new state (no merge) to prevent stale state', async () => {
            appleFeatureMonitor.state = { "Existing Feature": { regions: ["Old"], id: "exist-1" } };
            const newState = { "New Feature": { regions: ["New"], id: "new-1" } };
            
            jest.spyOn(Monitor.prototype, 'saveState').mockResolvedValue();

            await appleFeatureMonitor.saveState(newState);

            expect(Monitor.prototype.saveState).toHaveBeenCalledWith(newState);
        });
    });

    // Test notify method
    describe('notify method', () => {
        it('should send a single detailed embed for 3 or fewer added features', async () => {
            const changes = {
                added: [
                    { featureName: "New Feature", region: "New Region", id: "new-feature" },
                    { featureName: "Existing Feature", region: "New Locale", id: "existing-feature" },
                ],
            };
            await appleFeatureMonitor.notify(changes);

            expect(client.channels.cache.get).toHaveBeenCalledWith('mockChannelId');
            expect(mockChannel.send).toHaveBeenCalledTimes(1);

            const embed = mockChannel.send.mock.calls[0][0].embeds[0];
            expect(embed.data.title).toBe('🌟 ¡2 nuevas funciones de Apple disponibles! 🐸');
            expect(embed.data.color).toBe('#0071E3');
            expect(embed.addFields).toHaveBeenCalledWith([{
                name: '✨ New Feature',
                value: '📍 New Region\n🔗 http://apple.com/features#new-feature',
                inline: false
            }]);
            expect(embed.addFields).toHaveBeenCalledWith([{
                name: '✨ Existing Feature',
                value: '📍 New Locale\n🔗 http://apple.com/features#existing-feature',
                inline: false
            }]);
        });

        it('should send a single digest embed for more than 3 added features with correct double newlines for mobile lists', async () => {
            const changes = {
                added: [
                    { featureName: "Cat A: Feature 1", region: "Reg A", id: "1" },
                    { featureName: "Cat A: Feature 2", region: "Reg A", id: "2" },
                    { featureName: "Cat B: Feature 3", region: "Reg B", id: "3" },
                    { featureName: "Cat B: Feature 4", region: "Reg B", id: "4" },
                ],
            };
            await appleFeatureMonitor.notify(changes);

            expect(mockChannel.send).toHaveBeenCalledTimes(1);
            const embed = mockChannel.send.mock.calls[0][0].embeds[0];
            expect(embed.data.title).toBe('🌟 ¡4 nuevas funciones de Apple disponibles! 🐸');
            expect(embed.data.color).toBe('#0071E3');
            expect(embed.setDescription).toHaveBeenCalledWith(expect.stringContaining('Se han detectado nuevas funciones para: **Reg A**, **Reg B**\n\n**Novedades por categoría:**\n\n- **Cat A** (2): Feature 1, Feature 2'));
            expect(embed.setDescription).toHaveBeenCalledWith(expect.stringContaining('- **Cat B** (2): Feature 3, Feature 4'));
        });

        it('should use OS-specific name in embed title if present in monitor name', async () => {
            const iosMonitor = new AppleFeatureMonitor('AppleFeature:iOS', monitorConfig);
            iosMonitor.getNotificationChannel = jest.fn().mockReturnValue(mockChannel);
            
            const changes = { added: [{ featureName: "New Feature", region: "New Region", id: "1" }] };
            await iosMonitor.notify(changes);
            
            const embed = mockChannel.send.mock.calls[0][0].embeds[0];
            expect(embed.data.title).toBe('🌟 ¡Nueva función de iOS disponible! 🐸');
        });

        it('should group colon-free feature names under fallback category "Otras" in digest mode', async () => {
            const changes = {
                added: [
                    { featureName: "Just Feature 1", region: "Reg A", id: "1" },
                    { featureName: "Just Feature 2", region: "Reg A", id: "2" },
                    { featureName: "Just Feature 3", region: "Reg B", id: "3" },
                    { featureName: "Just Feature 4", region: "Reg C", id: "4" },
                ],
            };
            await appleFeatureMonitor.notify(changes);

            // mockChannel is cleared before each test
            expect(mockChannel.send).toHaveBeenCalledTimes(1);
            const embed = mockChannel.send.mock.calls[0][0].embeds[0];
            expect(embed.data.title).toBe('🌟 ¡4 nuevas funciones de Apple disponibles! 🐸');
            expect(embed.setDescription).toHaveBeenCalledWith(expect.stringContaining('- **Otras** (4): Just Feature 1, Just Feature 2, Just Feature 3, Just Feature 4'));
        });

        it('should send a detailed embed for each removed feature/region', async () => {
            const changes = {
                removed: [
                    { featureName: "Old Feature", region: "Old Region", id: "old-feature" },
                ],
            };
            await appleFeatureMonitor.notify(changes);

            expect(mockChannel.send).toHaveBeenCalledTimes(1);
            const embed = mockChannel.send.mock.calls[0][0].embeds[0];
            expect(embed.data.title).toBe('🚫 ¡Función de Apple eliminada! 🐸');
            expect(embed.data.color).toBe('#F44336');
            expect(embed.addFields).toHaveBeenCalledWith([{
                name: '✨ Old Feature',
                value: '📍 Old Region\n🔗 http://apple.com/features#old-feature',
                inline: false
            }]);
        });

        it('should log an error if notification channel not found', async () => {
            client.channels.cache.get.mockReturnValueOnce(undefined);
            const changes = { added: [{ featureName: "Test", region: "Test", id: "test" }] };

            await appleFeatureMonitor.notify(changes);

            expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Notification channel not found for %s.'), 'AppleFeature');
            expect(mockChannel.send).not.toHaveBeenCalled();
        });
    });

    describe('Multi-OS robust parsing', () => {
        it('should parse nested .features .section-content structures independently', () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="nested-features">
                        <div class="section-content">
                            <h2>Feature 1</h2>
                            <ul><li>Chile</li></ul>
                        </div>
                        <div class="section-content">
                            <h2>Feature 2</h2>
                            <ul><li>Chile</li></ul>
                        </div>
                    </div>
                </body>
                </html>
            `;
            const parsed = appleFeatureMonitor.parse(html);
            expect(parsed['Feature 1']).toBeDefined();
            expect(parsed['Feature 1'].id).toBe('nested-features');
            expect(parsed['Feature 2']).toBeDefined();
            expect(parsed['Feature 2'].id).toBe('nested-features');
        });

        it('should parse macOS HTML structure (.features with h4)', () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="macos-feat">
                        <div class="section-content">
                            <h4>macOS Feature</h4>
                            <ul><li>Chile</li></ul>
                        </div>
                    </div>
                </body>
                </html>
            `;
            const parsed = appleFeatureMonitor.parse(html);
            expect(parsed['macOS Feature']).toBeDefined();
            expect(parsed['macOS Feature'].regions).toContain('Chile');
        });

        it('should parse watchOS HTML structure (.section-content with h2 in table-heading)', () => {
            const html = `
                <html>
                <body>
                    <div class="section-content" id="watchos-feat">
                        <div class="table-heading">
                            <h2>watchOS Feature</h2>
                        </div>
                        <div class="table-body">
                            <ul><li>Chile</li></ul>
                        </div>
                    </div>
                </body>
                </html>
            `;
            const parsed = appleFeatureMonitor.parse(html);
            expect(parsed['watchOS Feature']).toBeDefined();
            expect(parsed['watchOS Feature'].regions).toContain('Chile');
        });
    });

    describe('Fresh Install & Migration logic', () => {
        it('should flag isFreshInstall if state file is completely absent', async () => {
            const storage = require('../src/storage');
            storage.read = jest.fn().mockResolvedValue({});
            storage.write = jest.fn().mockResolvedValue();
            const fs = require('fs');
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                return false;
            });

            await appleFeatureMonitor.loadState();
            expect(appleFeatureMonitor.isFreshInstall).toBe(true);
        });

        it('should migrate legacy file for AppleFeature:iOS', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            appleFeatureMonitor.config.file = './config/apple_features_ios.json';
            
            // Mock that new file doesn't exist, but legacy one does
            const fs = require('fs');
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const legacyState = { "Legacy": { regions: ["Chile"], id: "1" } };
            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValue(legacyState);
            const storage = require('../src/storage');
            storage.write = jest.fn().mockResolvedValue();

            const state = await appleFeatureMonitor.loadState();
            expect(state).toEqual(legacyState);
            expect(storage.write).toHaveBeenCalledWith(appleFeatureMonitor.config.file, legacyState);
            expect(appleFeatureMonitor.isFreshInstall).toBeFalsy();
        });

        it('should flag isFreshInstall if migrated legacy file is empty', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            const fs = require("fs");

            
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const storage = require("../src/storage");

            const emptyLegacyState = {};
            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValue(emptyLegacyState);
            storage.write = jest.fn().mockResolvedValue();

            const state = await appleFeatureMonitor.loadState();
            expect(state).toEqual(emptyLegacyState);
            expect(storage.write).toHaveBeenCalledWith(appleFeatureMonitor.config.file, emptyLegacyState);
            expect(appleFeatureMonitor.isFreshInstall).toBe(true);
        });

        it('should handle readJSON failure during legacy migration by preserving retry state and not saving fallback data', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            appleFeatureMonitor.config.file = './config/apple_features_ios.json';
            
            const fs = require("fs");
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockRejectedValueOnce(new Error('Permission denied'));
            const storage = require("../src/storage");
            storage.write = jest.fn().mockResolvedValue();

            let state = await appleFeatureMonitor.loadState();
            expect(state).toEqual({});
            expect(storage.write).not.toHaveBeenCalled();
            expect(appleFeatureMonitor.isMigrationPending).toBe(true);

            appleFeatureMonitor.fetch = jest.fn().mockResolvedValue('<html/>');
            appleFeatureMonitor.parse = jest.fn().mockReturnValue({ 'Apple Intelligence': { regions: ['US'], id: '1' } });

            // check() runs, but migration is pending, so it retries loadState() which fails again
            jest.spyOn(fsExtra, 'readJSON').mockRejectedValueOnce(new Error('Permission denied'));
            await appleFeatureMonitor.check();
            expect(storage.write).not.toHaveBeenCalled();
            expect(appleFeatureMonitor.isMigrationPending).toBe(true);
            
            // Try again, this time it succeeds during check()
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValueOnce({
                'Apple Intelligence': { regions: ['US'], id: '1' }
            });
            await appleFeatureMonitor.check();
            expect(storage.write).toHaveBeenCalledWith('./config/apple_features_ios.json', { 'Apple Intelligence': { regions: ['US'], id: '1' } });
            expect(appleFeatureMonitor.isMigrationPending).toBe(false);
            expect(appleFeatureMonitor.state).toEqual({ 'Apple Intelligence': { regions: ['US'], id: '1' } });
        });

        it('should handle storage.write failure during legacy migration by preserving retry state', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            appleFeatureMonitor.config.file = './config/apple_features_ios.json';
            
            const fs = require("fs");
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValue({
                'Apple Intelligence': { regions: ['US'], id: '1' }
            });
            const storage = require("../src/storage");
            storage.write = jest.fn().mockRejectedValueOnce(new Error('Disk full'));

            await expect(appleFeatureMonitor.loadState()).rejects.toThrow('Disk full');
            expect(appleFeatureMonitor.isMigrationPending).toBe(true);
        });

        it('should retry legacy migration even if target file exists after a partial write failure', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            appleFeatureMonitor.config.file = './config/apple_features_ios.json';
            
            // Simulate the state where isMigrationPending is true from a previous failed write
            appleFeatureMonitor.isMigrationPending = true;
            
            const fs = require("fs");
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return true; // File exists now!
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValue({
                'Apple Intelligence': { regions: ['US'], id: '1' }
            });
            const storage = require("../src/storage");
            storage.write = jest.fn().mockResolvedValue();

            let state = await appleFeatureMonitor.loadState();
            
            expect(state).toEqual({ 'Apple Intelligence': { regions: ['US'], id: '1' } });
            expect(storage.write).toHaveBeenCalled();
            expect(appleFeatureMonitor.isMigrationPending).toBe(false);
        });

        it('should normalize legacy state keys and regions during migration', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            appleFeatureMonitor.config.file = './config/apple_features_ios.json';
            
            const fs = require("fs");
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const rawLegacyState = { 
                "Apple\xA0Intelligence": { regions: ["Spanish\xA0(Chile)"], id: "1" },
                "Apple Intelligence": { regions: ["US"], id: "2" },
                "Other Feature": { regions: ["Chile", " Chile "], id: "3" }
            };
            const expectedState = { 
                "Apple Intelligence": { regions: ["Spanish (Chile)", "US"], id: "1" },
                "Other Feature": { regions: ["Chile"], id: "3" }
            };

            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValue(rawLegacyState);
            const storage = require("../src/storage");
            storage.write = jest.fn().mockResolvedValue();

            const state = await appleFeatureMonitor.loadState();
            expect(state).toEqual(expectedState);
            expect(storage.write).toHaveBeenCalledWith(appleFeatureMonitor.config.file, expectedState);
        });

        it('should normalize legacy footnote artifacts in standard loadState() and preserve legitimate numbers', async () => {
            const fs = require('fs');
            jest.spyOn(fs, 'existsSync').mockReturnValue(true);

            const storage = require('../src/storage');
            storage.read = jest.fn().mockResolvedValue({
                "Apple Intelligence: Notifications: Summaries3": {
                    regions: ["Spanish (Chile)", "Spanish (Latin America)"],
                    id: "apple-intelligence-notifications-summaries",
                },
                "Communications: International Emergency Calling 4This feature is available when traveling abroad to the following countries and regions.": {
                    regions: ["Chile5", "Spanish (Chile)2"],
                    id: "communications-international-emergency",
                },
                "Feature 1": {
                    regions: ["Region 1", "iOS 27", "Tamil (Tamil99)", "USB4", "IPv6"],
                    id: "feature-1",
                },
                "Protocol v2": {
                    regions: ["Chile"],
                    id: "protocol-v2",
                },
                "Bluetooth5": {
                    regions: ["Chile"],
                    id: "bluetooth-5",
                },
            });

            const state = await appleFeatureMonitor.loadState();

            expect(state).toEqual({
                "Apple Intelligence: Notifications: Summaries": {
                    regions: ["Spanish (Chile)", "Spanish (Latin America)"],
                    id: "apple-intelligence-notifications-summaries",
                },
                "Communications: International Emergency Calling This feature is available when traveling abroad to the following countries and regions.": {
                    regions: ["Chile", "Spanish (Chile)"],
                    id: "communications-international-emergency",
                },
                "Feature 1": {
                    regions: ["Region 1", "iOS 27", "Tamil (Tamil99)", "USB4", "IPv6"],
                    id: "feature-1",
                },
                "Protocol v2": {
                    regions: ["Chile"],
                    id: "protocol-v2",
                },
                "Bluetooth5": {
                    regions: ["Chile"],
                    id: "bluetooth-5",
                },
            });
        });

        it('should merge duplicate keys when legacy migration strips footnotes and NBSPs', async () => {
            appleFeatureMonitor.name = 'AppleFeature:iOS';
            appleFeatureMonitor.config.file = './config/apple_features_ios.json';

            const fs = require('fs');
            jest.spyOn(fs, 'existsSync').mockImplementation((path) => {
                if (path === appleFeatureMonitor.config.file) return false;
                if (path === './config/apple_features.json') return true;
                return false;
            });

            const fsExtra = require('fs-extra');
            jest.spyOn(fsExtra, 'readJSON').mockResolvedValue({
                "Apple\xA0Intelligence: Notifications: Summaries3": {
                    regions: ["Spanish\xA0(Chile)"],
                    id: "summaries",
                },
                "Apple Intelligence: Notifications: Summaries": {
                    regions: ["Spanish (Latin America)"],
                    id: "summaries-new",
                },
            });
            const storage = require('../src/storage');
            storage.write = jest.fn().mockResolvedValue();

            const state = await appleFeatureMonitor.loadState();
            const expected = {
                "Apple Intelligence: Notifications: Summaries": {
                    regions: ["Spanish (Chile)", "Spanish (Latin America)"],
                    id: "summaries",
                },
            };
            expect(state).toEqual(expected);
            expect(storage.write).toHaveBeenCalledWith(appleFeatureMonitor.config.file, expected);
        });

        it('should preserve headings with attached digits like Protocol v2 and Bluetooth5 across parse, loadState, and compare', async () => {
            const html = `
                <html>
                <body>
                    <div class="features" id="protocol-v2">
                        <h4>Protocol v2<sup class="footnote footnote-number"><a href="#footnote-1">1</a></sup></h4>
                        <ul>
                            <li>Chile</li>
                        </ul>
                    </div>
                    <div class="features" id="bluetooth-5">
                        <h4>Bluetooth5<sup class="footnote footnote-number"><a href="#footnote-2">2</a></sup></h4>
                        <ul>
                            <li>Chile</li>
                        </ul>
                    </div>
                </body>
                </html>
            `;
            const parsed = appleFeatureMonitor.parse(html);

            const fs = require('fs');
            jest.spyOn(fs, 'existsSync').mockReturnValue(true);
            const storage = require('../src/storage');
            storage.read = jest.fn().mockResolvedValue(parsed);

            appleFeatureMonitor.state = await appleFeatureMonitor.loadState();
            expect(appleFeatureMonitor.state).toEqual({
                "Protocol v2": { regions: ["Chile"], id: "protocol-v2" },
                "Bluetooth5": { regions: ["Chile"], id: "bluetooth-5" },
            });
            expect(appleFeatureMonitor.compare(appleFeatureMonitor.parse(html))).toBeNull();
        });

        it('should return empty changes in compare() when isFreshInstall is true to prevent spam', () => {
            appleFeatureMonitor.isFreshInstall = true;
            const changes = appleFeatureMonitor.compare({ "New Feature": { regions: ["Chile"], id: "1" } });
            
            expect(changes).toEqual({ added: [], removed: [] });
            expect(appleFeatureMonitor.isFreshInstall).toBeFalsy(); // Flag should be cleared
        });
    });
});
