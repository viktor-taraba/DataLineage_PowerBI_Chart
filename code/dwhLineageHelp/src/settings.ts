"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsModel = formattingSettings.Model;
import { DEFAULT_OPTIONS } from "./help";

export const THEME_ITEMS: powerbi.IEnumMember[] = [
    { value: "light", displayName: "Світла" },
    { value: "dark", displayName: "Темна" },
];

class HelpCard extends FormattingSettingsCard {
    /** Тема довідки. Акцентний колір, якого не змінювали, підлаштовується під тему. */
    theme = new formattingSettings.ItemDropdown({
        name: "theme", displayName: "Тема", items: THEME_ITEMS, value: THEME_ITEMS[0],
    });
    startSection = new formattingSettings.TextInput({
        name: "startSection", displayName: "Початковий розділ (ключ, напр. impact)", value: "", placeholder: "about",
    });
    sidebarWidth = new formattingSettings.NumUpDown({
        name: "sidebarWidth", displayName: "Ширина списку розділів", value: DEFAULT_OPTIONS.sidebarWidth,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 160 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 400 } },
    });
    fontSize = new formattingSettings.NumUpDown({
        name: "fontSize", displayName: "Розмір шрифту", value: DEFAULT_OPTIONS.fontSize,
        options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 10 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 18 } },
    });
    accent = new formattingSettings.ColorPicker({ name: "accent", displayName: "Акцентний колір", value: { value: DEFAULT_OPTIONS.accent } });
    name = "help";
    displayName = "Довідка";
    slices = [this.theme, this.startSection, this.sidebarWidth, this.fontSize, this.accent];
}

export class HelpFormattingModel extends FormattingSettingsModel {
    help = new HelpCard();
    cards = [this.help];
}
