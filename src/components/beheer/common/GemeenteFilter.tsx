import React, { useEffect } from 'react';
import type { VSContactGemeenteInLijst } from "~/types/contacts";
import type { VSUserWithRolesNew } from "~/types/users";
import { useDispatch, useSelector } from 'react-redux';
import { SearchFilter } from '~/components/common/SearchFilter';
import { FilterBar, FilterField, filterControlClassName } from '~/components/common/FilterBar';
import { AVAILABLE_MODULES } from '~/types/modules';
import { useModulesContacts } from '~/hooks/useModulesContacts';

import { 
  setNameFilter,
  setShowGemeentenWithoutStallingen,
  setShowGemeentenWithoutUsers,
  setShowGemeentenWithoutExploitanten,
  setSelectedModuleFilter,
  setStatusWebsiteFilter,
  resetFilters,
  selectGemeenteFilters,
} from '~/store/gemeenteFiltersSlice';

import type { VSContactExploitant } from "~/types/contacts";

interface GemeenteFilterProps {
  gemeenten: VSContactGemeenteInLijst[];
  users: VSUserWithRolesNew[];
  exploitanten?: VSContactExploitant[];
  onFilterChange: (filteredGemeenten: VSContactGemeenteInLijst[]) => void;
  showStallingenFilter?: boolean;
  showUsersFilter?: boolean;
  showExploitantenFilter?: boolean;
  showModulesFilter?: boolean;
  showWebsiteFilter?: boolean;
}

const GemeenteFilter: React.FC<GemeenteFilterProps> = ({
  gemeenten,
  users,
  exploitanten = [],
  onFilterChange,
  showStallingenFilter = false,
  showUsersFilter = false,
  showExploitantenFilter = false,
  showModulesFilter = false,
  showWebsiteFilter = false,
}) => {
  const dispatch = useDispatch();
  const filters = useSelector(selectGemeenteFilters);

  const allModulesContacts = useModulesContacts();

  // Initialize filters if they don't exist
  useEffect(() => {
    if (!filters) {
      dispatch(resetFilters());
    }
  }, [dispatch, filters]);

  const handleNameFilterChange = (value: string) => {
    dispatch(setNameFilter(value));
  };

  const handleResetFilters = () => {
    dispatch(resetFilters());
  };

  const getModulesForGemeente = (gemeenteId: string) => {
    return allModulesContacts.modulesContacts.filter(mc => mc.SiteID === gemeenteId);
  };

  const hasModule = (gemeenteId: string, moduleId: string) => {
    return getModulesForGemeente(gemeenteId).some(mc => mc.ModuleID === moduleId);
  };

  const getBeheertText = (gemeente: VSContactGemeenteInLijst) => {
    const managedIDs = gemeente.isManagingContacts?.map(c => c.childSiteID) || [];
    return managedIDs.map(id => {
      const g = gemeenten.find(ge => ge.ID === id);
      if (g) return g.CompanyName;
      const e = exploitanten.find(ex => ex.ID === id);
      if (e) return e.CompanyName;
      return "";
    }).filter(Boolean).join(" ").toLowerCase();
  };

  const getWordtBeheerdDoorText = (gemeente: VSContactGemeenteInLijst) => {
    const exploitantIDs = gemeente.isManagedByContacts?.map(c => c.parentSiteID) || [];
    return exploitantIDs.map(id => {
      const exploitant = exploitanten.find(e => e.ID === id);
      return exploitant ? exploitant.CompanyName : "";
    }).filter(Boolean).join(" ").toLowerCase();
  };

  useEffect(() => {
    const filtered = gemeenten
      .filter((gemeente) => {
        if (!filters?.nameFilter || filters.nameFilter === "") {
          return true;
        }
        const searchText = (filters.nameFilter || "").toLowerCase();
        const matchesName = gemeente.CompanyName?.toLowerCase().includes(searchText);
        const matchesBeheert = getBeheertText(gemeente).includes(searchText);
        const matchesWordtBeheerdDoor = getWordtBeheerdDoorText(gemeente).includes(searchText);
        return matchesName || matchesBeheert || matchesWordtBeheerdDoor;
      })
      .filter((gemeente) => {
        const hasExploitanten = (gemeente.isManagedByContacts?.length || 0) > 0;
        return (
          (!showStallingenFilter || 
            (!gemeente.hasStallingen && filters?.showGemeentenWithoutStallingen !== "no" || 
              gemeente.hasStallingen && filters?.showGemeentenWithoutStallingen !== "only")) &&
          (!showUsersFilter || 
            (!gemeente.hasUsers && filters?.showGemeentenWithoutUsers !== "no" || 
              gemeente.hasUsers && filters?.showGemeentenWithoutUsers !== "only")) &&
          (!showExploitantenFilter || 
            (!hasExploitanten && filters?.showGemeentenWithoutExploitanten !== "no" ||
              hasExploitanten && filters?.showGemeentenWithoutExploitanten !== "only")) &&
          (!showModulesFilter || 
            filters?.selectedModuleFilter === "all" ||
            filters?.selectedModuleFilter === "none" && getModulesForGemeente(gemeente.ID).length === 0 ||
            filters?.selectedModuleFilter.startsWith("wel_") && hasModule(gemeente.ID, filters.selectedModuleFilter.substring(4)) ||
            filters?.selectedModuleFilter.startsWith("geen_") && !hasModule(gemeente.ID, filters.selectedModuleFilter.substring(5)))
        );
      })
      .filter((gemeente) => {
        if (!showWebsiteFilter || filters?.statusWebsiteFilter === "all" || !filters?.statusWebsiteFilter) {
          return true;
        }
        const hasWebsite = gemeente.Status_website === "1";
        if (filters.statusWebsiteFilter === "yes") {
          return hasWebsite;
        }
        return !hasWebsite;
      });

    onFilterChange(filtered);
  }, [
    filters,
    gemeenten, 
    users,
    exploitanten,
    allModulesContacts.modulesContacts,
    showStallingenFilter,
    showUsersFilter,
    showExploitantenFilter,
    showModulesFilter,
    showWebsiteFilter,
    onFilterChange
  ]);

  // Compared against the values resetFilters() restores
  const activeAdvancedCount = [
    showWebsiteFilter && (filters?.statusWebsiteFilter || "all") !== "all",
    showStallingenFilter && (filters?.showGemeentenWithoutStallingen || "no") !== "no",
    showUsersFilter && (filters?.showGemeentenWithoutUsers || "no") !== "no",
    showExploitantenFilter && (filters?.showGemeentenWithoutExploitanten || "yes") !== "yes",
    showModulesFilter && (filters?.selectedModuleFilter || "all") !== "all",
  ].filter(Boolean).length;

  const hasAdvancedFilters = showStallingenFilter || showUsersFilter || showExploitantenFilter || showModulesFilter || showWebsiteFilter;

  const advanced = hasAdvancedFilters ? (
    <>
      {showWebsiteFilter && (
        <FilterField label="Heeft eigen info website" htmlFor="statusWebsiteFilter">
          <select
            id="statusWebsiteFilter"
            value={filters?.statusWebsiteFilter || "all"}
            onChange={(e) => dispatch(setStatusWebsiteFilter(e.target.value as "all" | "yes" | "no"))}
            className={filterControlClassName}
          >
            <option value="all">Alle</option>
            <option value="yes">Ja</option>
            <option value="no">Nee</option>
          </select>
        </FilterField>
      )}

      {showStallingenFilter && (
        <FilterField label="Zonder stallingen" htmlFor="showGemeentenWithoutStallingen">
          <select 
            id="showGemeentenWithoutStallingen" 
            value={filters?.showGemeentenWithoutStallingen || "no"}
            onChange={(e) => dispatch(setShowGemeentenWithoutStallingen(e.target.value as "yes"|"no"|"only"))}
            className={filterControlClassName}
          >
            <option value="yes">Tonen</option>
            <option value="no">Verbergen</option>
            <option value="only">Alleen deze tonen</option>
          </select>
        </FilterField>
      )}

      {showUsersFilter && (
        <FilterField label="Zonder gebruikers" htmlFor="showGemeentenWithoutUsers">
          <select 
            id="showGemeentenWithoutUsers" 
            value={filters?.showGemeentenWithoutUsers || "no"}
            onChange={(e) => dispatch(setShowGemeentenWithoutUsers(e.target.value as "yes"|"no"|"only"))}
            className={filterControlClassName}
          >
            <option value="yes">Tonen</option>
            <option value="no">Verbergen</option>
            <option value="only">Alleen deze tonen</option>
          </select>
        </FilterField>
      )}

      {showExploitantenFilter && (
        <FilterField label="Zonder exploitanten" htmlFor="showGemeentenWithoutExploitanten">
          <select 
            id="showGemeentenWithoutExploitanten" 
            value={filters?.showGemeentenWithoutExploitanten || "yes"}
            onChange={(e) => dispatch(setShowGemeentenWithoutExploitanten(e.target.value as "yes"|"no"|"only"))}
            className={filterControlClassName}
          >
            <option value="yes">Tonen</option>
            <option value="no">Verbergen</option>
            <option value="only">Alleen deze tonen</option>
          </select>
        </FilterField>
      )}

      {showModulesFilter && (
        <FilterField label="Module" htmlFor="selectedModuleFilter" className="w-64">
          <select 
            id="selectedModuleFilter" 
            value={filters?.selectedModuleFilter || "all"}
            onChange={(e) => dispatch(setSelectedModuleFilter(e.target.value))}
            className={filterControlClassName}
          >
            <option value="all">Alle modules</option>
            <option value="none">Geen modules</option>
            <optgroup label="Heeft module">
              {AVAILABLE_MODULES.map((module) => (
                <option key={`wel_${module.ID}`} value={`wel_${module.ID}`}>
                  {module.Name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Heeft module niet">
              {AVAILABLE_MODULES.map((module) => (
                <option key={`geen_${module.ID}`} value={`geen_${module.ID}`}>
                  Geen {module.Name}
                </option>
              ))}
            </optgroup>
          </select>
        </FilterField>
      )}
    </>
  ) : undefined;

  return (
    <FilterBar
      advanced={advanced}
      activeAdvancedCount={activeAdvancedCount}
      onReset={handleResetFilters}
      canReset={!!filters?.nameFilter || activeAdvancedCount > 0}
    >
      <SearchFilter
        id="gemeenteName"
        label="Zoeken"
        placeholder="Naam of organisatie met toegang"
        value={filters?.nameFilter || ""}
        onChange={handleNameFilterChange}
        className="w-80"
        inputClassName={filterControlClassName}
      />
    </FilterBar>
  );
};

export default GemeenteFilter;
